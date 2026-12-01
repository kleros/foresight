import type { Address } from "viem";

import type { GroupTradeKeysQuery, GroupTradeRowsQuery } from "@/lib/graphql/generated/graphql";

import type { GroupPredictionTrade, GroupTrade } from "../types";
import { TRADE_PAGE, toExternals, toPredictions, type TradesCursor } from "./toSessionTrades";

type EntryKey = GroupTradeKeysQuery["GroupPrediction"][number];

/** A trade a page shows, named before its rows are read. */
export type GroupTradeKey = { kind: "group"; entry: EntryKey } | { kind: "external"; transactionHash: string };

const lower = (value: string) => value.toLowerCase() as Address;

/**
 * One page of trades, newest first: group predictions and external transactions merged by block, a group prediction
 * before an external transaction in the same block, and the cursor past them; null once both are read to the end.
 */
export function pageGroupKeys(
  keys: GroupTradeKeysQuery,
  cursor: TradesCursor,
): { page: GroupTradeKey[]; next: TradesCursor | null } {
  const page: GroupTradeKey[] = [];
  let entries = 0;
  let externals = 0;
  while (page.length < TRADE_PAGE) {
    const entry = keys.GroupPrediction[entries];
    const external = keys.Swap[externals];
    if (entry && (!external || BigInt(entry.blockNumber) >= BigInt(external.blockNumber))) {
      page.push({ kind: "group", entry });
      entries += 1;
    } else if (external) {
      page.push({ kind: "external", transactionHash: external.transactionHash });
      externals += 1;
    } else {
      break;
    }
  }
  const more = entries < keys.GroupPrediction.length || externals < keys.Swap.length;
  return {
    page,
    next: more ? { predictions: cursor.predictions + entries, externals: cursor.externals + externals } : null,
  };
}

/** Each entry's rows split per session, so a question's trade holds only its own options. */
function toGroupPrediction(entry: EntryKey, rows: GroupTradeRowsQuery): GroupPredictionTrade {
  const own = rows.Prediction.filter((row) => row.groupPrediction_id === entry.id);
  const sessions = [...new Set(own.map((row) => row.childMarket?.session_id ?? ""))];
  return {
    kind: "group",
    id: entry.id,
    blockNumber: BigInt(entry.blockNumber),
    timestamp: Number(entry.timestamp),
    executor: lower(entry.executor_id),
    owner: lower(entry.executor?.owner ?? entry.executor_id),
    questions: sessions.flatMap((session) =>
      toPredictions(
        own.filter((row) => (row.childMarket?.session_id ?? "") === session),
        rows.predictionSwaps,
        rows.Transfer,
      ).map((trade) => ({ session, trade })),
    ),
  };
}

/** The page's trades in its keys' order; a key whose rows did not come back is left out. */
export function toGroupTrades(page: GroupTradeKey[], rows: GroupTradeRowsQuery): GroupTrade[] {
  const externals = new Map(toExternals(rows.externalSwaps).map((trade) => [trade.id, trade]));
  return page.flatMap((key): GroupTrade[] => {
    if (key.kind === "external") {
      const trade = externals.get(key.transactionHash);
      return trade ? [trade] : [];
    }
    const trade = toGroupPrediction(key.entry, rows);
    return trade.questions.length > 0 ? [trade] : [];
  });
}

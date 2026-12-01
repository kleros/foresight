"use client";

import { skipToken, useInfiniteQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";
import { STALE_TIME } from "@/lib/query";

import { routerCounterparties } from "./getSessionTrades";
import type { GroupTrade } from "../types";
import { pageGroupKeys, toGroupTrades } from "../utils/toGroupTrades";
import { FIRST_PAGE, KEYS_READ, type TradesCursor } from "../utils/toSessionTrades";

const GROUP_TRADE_KEYS = graphql(`
  query GroupTradeKeys(
    $entries: GroupPrediction_bool_exp!
    $sessions: [String!]!
    $entryOffset: Int!
    $externalOffset: Int!
    $limit: Int!
    $externalLimit: Int!
  ) {
    GroupPrediction(
      where: $entries
      order_by: [{ blockNumber: desc }, { id: desc }]
      offset: $entryOffset
      limit: $limit
    ) {
      id
      blockNumber
      timestamp
      executor_id
      executor {
        owner
      }
      transactionHashes
    }
    Swap(
      where: { childMarket: { session_id: { _in: $sessions } }, executor_id: { _is_null: true } }
      distinct_on: [blockNumber, transactionHash]
      order_by: [{ blockNumber: desc }, { transactionHash: desc }]
      offset: $externalOffset
      limit: $externalLimit
    ) {
      blockNumber
      transactionHash
    }
  }
`);

const GROUP_TRADE_ROWS = graphql(`
  query GroupTradeRows(
    $entries: [String!]!
    $sessions: [String!]!
    $predictionTxs: [String!]!
    $externalTxs: [String!]!
    $routers: [String!]!
  ) {
    Prediction(
      where: { groupPrediction_id: { _in: $entries } }
      order_by: [{ blockNumber: asc }, { transactionHash: asc }, { childMarket_id: asc }]
    ) {
      groupPrediction_id
      transactionHash
      blockNumber
      timestamp
      childMarket_id
      childMarket {
        session_id
        downToken
        upToken
      }
      executor_id
      executor {
        owner
      }
      downDelta
      upDelta
      downBalance
      upBalance
      downSwapUnderlying
      downSwapTokens
      upSwapUnderlying
      upSwapTokens
      downAvgPrice
      upAvgPrice
      downPriceBefore
      downPriceAfter
      upPriceBefore
      upPriceAfter
    }
    predictionSwaps: Swap(
      where: {
        childMarket: { session_id: { _in: $sessions } }
        transactionHash: { _in: $predictionTxs }
        executor_id: { _is_null: false }
      }
      order_by: [{ logIndex: asc }]
    ) {
      transactionHash
      executor_id
      childMarket_id
      logIndex
      outcomeAmount
      underlyingAmount
      pool {
        outcomeIndex
      }
    }
    externalSwaps: Swap(
      where: {
        childMarket: { session_id: { _in: $sessions } }
        transactionHash: { _in: $externalTxs }
        executor_id: { _is_null: true }
      }
      order_by: [{ logIndex: asc }]
    ) {
      transactionHash
      blockNumber
      timestamp
      sender
      childMarket_id
      outcomeAmount
      underlyingAmount
      pool {
        outcomeIndex
      }
    }
    Transfer(where: { transactionHash: { _in: $predictionTxs }, counterparty: { _in: $routers } }) {
      id
      transactionHash
      executor_id
      token
      amount
    }
  }
`);

/** Every group's trades. */
export const groupTradesKeyPrefix = ["group-trades"] as const;

export const groupTradesKey = (groupId: string | undefined, executor?: Address) =>
  [...groupTradesKeyPrefix, groupId, executor?.toLowerCase() ?? "all"] as const;

/**
 * One page of the group's trades, newest first, and where the next page starts; null at the end. With `executor`,
 * only that trade wallet's group predictions; without, everyone's and the swaps made outside any trade wallet.
 */
export async function fetchGroupTrades(
  groupId: string,
  sessions: string[],
  executor: Address | undefined,
  cursor: TradesCursor = FIRST_PAGE,
): Promise<{ trades: GroupTrade[]; next: TradesCursor | null }> {
  const keys = await fetchGraphql(
    GROUP_TRADE_KEYS,
    {
      entries: {
        group_id: { _eq: groupId },
        ...(executor ? { executor_id: { _eq: executor.toLowerCase() } } : {}),
      },
      sessions,
      entryOffset: cursor.predictions,
      externalOffset: cursor.externals,
      limit: KEYS_READ,
      externalLimit: executor ? 0 : KEYS_READ,
    },
    { alone: true },
  );
  const { page, next } = pageGroupKeys(keys, cursor);
  if (page.length === 0) return { trades: [], next };
  const entries = page.flatMap((key) => (key.kind === "group" ? [key.entry] : []));
  const rows = await fetchGraphql(
    GROUP_TRADE_ROWS,
    {
      entries: entries.map((entry) => entry.id),
      sessions,
      predictionTxs: [...new Set(entries.flatMap((entry) => entry.transactionHashes))],
      externalTxs: page.flatMap((key) => (key.kind === "external" ? [key.transactionHash] : [])),
      routers: routerCounterparties(),
    },
    { alone: true },
  );
  return { trades: toGroupTrades(page, rows), next };
}

/** Pages are read by offset, so a trade landing between reads shifts the next page onto rows already shown. */
const unique = (trades: GroupTrade[]) => {
  const seen = new Set<string>();
  return trades.filter((trade) => !seen.has(trade.id) && Boolean(seen.add(trade.id)));
};

/** The group's trades, or one trade wallet's; `sessions` are the group's members. */
export function useGroupTrades(groupId: string | undefined, sessions: string[], executor?: Address) {
  return useInfiniteQuery({
    queryKey: [...groupTradesKey(groupId, executor), sessions],
    queryFn: groupId ? ({ pageParam }) => fetchGroupTrades(groupId, sessions, executor, pageParam) : skipToken,
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => page.next ?? undefined,
    select: (data) => unique(data.pages.flatMap((page) => page.trades)),
    staleTime: STALE_TIME.live,
  });
}

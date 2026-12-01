"use client";

import { useState } from "react";

import clsx from "clsx";
import { useAccount } from "wagmi";

import { approxCollateral } from "@/features/sessions/components/SessionMetricDialog";
import type { GroupPredictionTrade, GroupTrade, SessionDetail } from "@/features/sessions/types";
import { optionNoun, optionNounSingular } from "@/features/sessions/utils/optionNoun";

import { shortenAddress } from "@/utils/address";
import { formatLocalInstant, timeAgo } from "@/utils/date";

import { optionName, tradeCollateral } from "./groupTradeAmounts";
import { GroupTradeDialog } from "./GroupTradeDialog";

const ROW =
  "grid min-w-0 w-full grid-cols-[5rem_minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 py-2 text-left md:grid-cols-[6rem_9rem_minmax(0,1fr)_8rem]";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function When({ timestamp }: { timestamp: number }) {
  const instant = new Date(timestamp * 1000);
  return (
    <span className="text-fs-text-secondary" title={formatLocalInstant(instant)}>
      {timeAgo(instant)}
    </span>
  );
}

/** One row per group prediction and per external transaction; a group prediction opens its per-question popup. */
export function GroupTradeList({ trades, details }: { trades: GroupTrade[]; details: readonly SessionDetail[] }) {
  const { address } = useAccount();
  const [open, setOpen] = useState<GroupPredictionTrade | null>(null);

  const symbol = details[0]?.collateralSymbol ?? null;
  // under 0.005 either way shows 0, not -0
  const formatCollateral = (value: number | null) =>
    approxCollateral(value !== null && Math.abs(value) < 0.005 ? 0 : value, symbol);
  const traderOf = (trade: GroupPredictionTrade) =>
    address && trade.owner === address.toLowerCase() ? "You" : shortenAddress(trade.owner);
  const events = [optionNounSingular(details[0]?.itemName ?? null), optionNoun(details[0]?.itemNamePlural ?? null)];

  return (
    <>
      <ul className="text-fs-text-primary divide-fs-border divide-y text-sm">
        {trades.map((trade) => (
          <li key={trade.id}>
            {trade.kind === "external" ? (
              <div className={ROW}>
                <When timestamp={trade.timestamp} />
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{trade.sender ? shortenAddress(trade.sender) : "-"}</span>
                  <span className="text-fs-text-secondary border-fs-border rounded-full border px-1.5 text-xs">
                    External
                  </span>
                </span>
                <span className="text-fs-text-secondary truncate max-md:col-start-2">
                  {trade.legs.map((leg) => optionName(details, leg.childMarket) ?? leg.childMarket).join(", ")}
                </span>
                <span className="text-right tabular-nums max-md:col-start-3 max-md:row-start-1">
                  {formatCollateral(tradeCollateral(details, trade))}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setOpen(trade)}
                className={clsx(ROW, "hover:bg-fs-surface-tint rounded-fs-control -mx-2 cursor-pointer px-2")}
              >
                <When timestamp={trade.timestamp} />
                <span className="truncate">{traderOf(trade)}</span>
                <span className="text-fs-text-secondary truncate max-md:col-start-2">
                  {plural(trade.questions.length, "question", "questions")} ·{" "}
                  {plural(
                    trade.questions.reduce((count, question) => count + question.trade.options.length, 0),
                    events[0]!,
                    events[1]!,
                  )}
                </span>
                <span className="text-right tabular-nums max-md:col-start-3 max-md:row-start-1">
                  {formatCollateral(tradeCollateral(details, trade))}
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <GroupTradeDialog
        trade={open}
        trader={open ? traderOf(open) : ""}
        details={details}
        formatCollateral={formatCollateral}
        onClose={() => setOpen(null)}
      />
    </>
  );
}

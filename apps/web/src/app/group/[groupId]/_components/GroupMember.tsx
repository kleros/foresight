"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";

import clsx from "clsx";
import { useAccount } from "wagmi";

import { sessionHasLiquidity, useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices } from "@/features/liquidity/api/getParentPrices";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import { useSessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import { useRenderAtClose } from "@/features/sessions/hooks/useRenderAtClose";
import type { SessionDetail } from "@/features/sessions/types";
import { optionNoun } from "@/features/sessions/utils/optionNoun";
import {
  decisionRows,
  formatDecisionPrice,
  groupChart,
  groupRows,
  type DecisionRow,
  type GroupRow,
} from "@/features/sessions/utils/sessionGroup";
import { statusChip } from "@/features/sessions/utils/statusChip";
import { resolutionOpened, sessionStatus } from "@/features/sessions/utils/toSessionDetail";

import { StatusChip } from "@/components/ui/StatusChip";

import type { OptionResult } from "@/utils/sessionResults";

import { executorAddress } from "@/lib/trade-executor/executor";

import { sessionFactoryAddress, tradeExecutorFactoryAddress } from "@/config/contracts";
import { paths } from "@/config/paths";

import { resolutionRead } from "@/app/market/[parentMarket]/_components/resolutionRead";

import { memberFigures, type MemberFigures } from "./memberFigures";
import { useSettlement } from "./useSettlement";

const SessionChart = dynamic(() => import("@/features/sessions/components/SessionChart").then((m) => m.SessionChart), {
  ssr: false,
  loading: () => <div className="fs-skeleton h-70" aria-busy />,
});

export type ReportFigures = (sessionId: string, figures: MemberFigures | "failed" | undefined) => void;

/** One member of the group, read and shown as its own session page reads it, reporting its figures to the totals. */
export function GroupMember({
  member,
  onFigures,
}: {
  member: SessionGroup["members"][number];
  onFigures: ReportFigures;
}) {
  const session = useSession(member.parentMarket);
  const detail = session.data ?? undefined;
  const { address } = useAccount();
  const now = new Date();
  const stats = useSessionStats(detail?.id);
  const pools = useLiquidityPools(
    detail?.setupComplete
      ? { parentMarket: detail.parentMarket, childMarkets: detail.options.map((option) => option.market) }
      : undefined,
    // as the session page does: past the resolution date the session trades only while a pool holds liquidity
    { poll: resolutionOpened(detail?.closesAt ?? null, now) },
  );
  const prices = useParentPrices(pools.data?.session);
  const read = resolutionRead(detail, sessionFactoryAddress());
  const resolution = useSessionResolution(read);
  const chart = useSessionChart(detail);
  const factory = tradeExecutorFactoryAddress();
  const ledger = useSessionLedger(detail?.id, address && factory ? executorAddress(factory, address) : undefined);
  const settlement = useSettlement(address, read, resolution.parent);
  useRenderAtClose(detail?.closesAt);

  const failed = session.data === null || session.isError;
  const figures = failed
    ? "failed"
    : detail &&
      memberFigures({
        session: detail,
        stats,
        parent: resolution.parent,
        connected: Boolean(address),
        ledger,
        settlement,
      });
  // the totals keep the last figures they were given, and ignore an unchanged report
  useEffect(() => onFigures(member.id, figures));

  if (failed) {
    return (
      <MemberShell>
        <p className="text-fs-text-secondary text-sm">
          Could not load session {member.id} of this group. Try again in a moment.
        </p>
      </MemberShell>
    );
  }
  if (!detail) {
    return (
      <MemberShell>
        <div className="fs-skeleton h-6 w-2/5" aria-busy />
        <div className="fs-skeleton h-40" aria-busy />
      </MemberShell>
    );
  }

  const status = sessionStatus(
    detail,
    now,
    pools.data ? sessionHasLiquidity(pools.data) : undefined,
    resolution.parent,
  );
  const [chartWindow] = chart.data
    ? groupChart([{ session: detail, status, data: chart.data }], now.getTime() / 1000)
    : [];
  const noun = optionNoun(detail.itemNamePlural);
  const pricesFailed = pools.isError || prices.isError;
  const priced = pricesFailed
    ? undefined
    : prices.data?.flatMap(({ outcomeIndex, price, liquidity }) =>
        price === null ? [] : [{ outcomeIndex, price, liquidity }],
      );
  const decisions = priced ? decisionRows([{ session: detail, status, prices: priced }]) : [];
  const rows = groupRows([{ session: detail, resolution }]);
  const ranked = [
    ...decisions.flatMap((decision) => rows.filter((row) => row.outcomeIndex === decision.outcomeIndex)),
    ...rows.filter((row) => !decisions.some((decision) => decision.outcomeIndex === row.outcomeIndex)),
  ];

  return (
    <MemberShell>
      <div className="border-fs-border flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-b pb-3">
        <h2 className="text-fs-text-primary min-w-0 text-lg font-semibold wrap-break-word">
          <Link href={paths.market.getHref(detail.parentMarket)} className="hover:text-fs-text-accent">
            {detail.name}
          </Link>
        </h2>
        <span className="flex flex-wrap items-center gap-3">
          <span className="type-caption text-fs-text-secondary">
            {detail.outcomeCount} {noun}
          </span>
          <StatusChip tone={statusChip[status].tone} label={statusChip[status].label} />
        </span>
      </div>
      {chart.isError ? (
        <p className="text-fs-text-secondary text-sm">Could not load the price history. Reload in a moment.</p>
      ) : chartWindow && chart.data ? (
        <SessionChart
          data={chart.data}
          startTime={chartWindow.startTime}
          endTime={status !== "trading" ? chartWindow.endTime : null}
          noun={noun}
        />
      ) : (
        <div className="fs-skeleton h-70" aria-busy />
      )}
      {pricesFailed ? (
        <p className="text-fs-text-secondary text-sm">Could not read this session&apos;s decision prices.</p>
      ) : null}
      <ol aria-label={`${detail.name}: ${noun} by decision price`} className="divide-fs-border flex flex-col divide-y">
        {ranked.map((row) => (
          <EventRow
            key={row.option.market}
            row={row}
            decision={decisions.find((decision) => decision.outcomeIndex === row.outcomeIndex)}
            illiquid={
              !pricesFailed && prices.data?.find((price) => price.outcomeIndex === row.outcomeIndex)?.liquidity === 0n
            }
            closed={status === "closed" || status === "resolved"}
            pricePending={!pricesFailed && priced === undefined}
            symbol={detail.collateralSymbol}
          />
        ))}
      </ol>
    </MemberShell>
  );
}

function MemberShell({ children }: { children: ReactNode }) {
  return (
    <section className="bg-fs-surface rounded-fs border-fs-border flex flex-col gap-4 border p-4 md:p-6">
      {children}
    </section>
  );
}

const RESULT_TEXT: Record<OptionResult["kind"], string | null> = {
  final: null,
  waiting: "Waiting for result",
  "not-selected": "Not selected",
  invalid: "Invalid",
  unread: "Result unknown",
  loading: null,
};

function EventRow({
  row,
  decision,
  illiquid,
  closed,
  pricePending,
  symbol,
}: {
  row: GroupRow;
  decision: DecisionRow | undefined;
  illiquid: boolean;
  closed: boolean;
  pricePending: boolean;
  symbol: SessionDetail["collateralSymbol"];
}) {
  const result = row.result && (row.result.kind === "final" ? row.result.text : RESULT_TEXT[row.result.kind]);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
      <span className="flex min-w-0 items-center gap-2">
        <span className="size-2 flex-none rounded-full" style={{ backgroundColor: row.option.color }} aria-hidden />
        <span className="text-fs-text-primary min-w-0 wrap-break-word">{row.option.name}</span>
        {decision?.leading ? <StatusChip tone="done" label="Leads this session" /> : null}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {illiquid ? <Flag>No liquidity</Flag> : null}
        {closed ? <Flag>Not trading</Flag> : null}
        {result ? <span className="text-fs-text-secondary">{result}</span> : null}
        <span className={clsx("tabular-nums", decision ? "text-fs-text-primary" : "text-fs-text-secondary")}>
          {decision
            ? `${formatDecisionPrice(decision.price)}${symbol ? ` ${symbol}` : ""}`
            : pricePending
              ? "…"
              : "No price"}
        </span>
      </span>
    </li>
  );
}

function Flag({ children }: { children: ReactNode }) {
  return <span className="border-fs-border text-fs-text-secondary rounded-full border px-1.5 text-xs">{children}</span>;
}

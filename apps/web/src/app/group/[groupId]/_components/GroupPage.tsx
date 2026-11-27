"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { sessionHasLiquidity, useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { resultLabel, type ResultLabel } from "@/features/resolution/utils/resultLabel";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useSessionGroup } from "@/features/sessions/api/getSessionGroup";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import { approxCollateral } from "@/features/sessions/components/SessionMetricDialog";
import type { SessionDetail } from "@/features/sessions/types";
import { optionNoun } from "@/features/sessions/utils/optionNoun";
import { groupAmounts, groupChart, groupRows, type MemberAmounts } from "@/features/sessions/utils/sessionGroup";
import { statusChip } from "@/features/sessions/utils/statusChip";
import { resolutionOpened, sessionStatus } from "@/features/sessions/utils/toSessionDetail";

import { PageMessage } from "@/components/layout/PageMessage";
import { StatusChip } from "@/components/ui/StatusChip";

import { sessionFactoryAddress } from "@/config/contracts";
import { paths } from "@/config/paths";

import { resolutionRead } from "../../../market/[parentMarket]/_components/resolutionRead";
import { useMyTrades, type MyTrades } from "../../../market/[parentMarket]/_components/useMyTrades";

const SessionChart = dynamic(() => import("@/features/sessions/components/SessionChart").then((m) => m.SessionChart), {
  ssr: false,
});

/** A member's figures for the group totals; `traded` and `partial` describe the visitor's own figures. */
type MemberFigures =
  | { state: "unread" | "failed" }
  | { state: "read"; amounts: MemberAmounts; traded: boolean; partial: boolean; symbol: string | null };

type ReportFigures = (parentMarket: string, figures: MemberFigures) => void;

const AMOUNT_FIELDS = ["cost", "pnl", "volume", "notional", "positions"] as const;

const sameFigures = (a: MemberFigures | undefined, b: MemberFigures) =>
  a !== undefined &&
  a.state === b.state &&
  (a.state !== "read" ||
    (b.state === "read" &&
      a.traded === b.traded &&
      a.partial === b.partial &&
      a.symbol === b.symbol &&
      a.amounts.session === b.amounts.session &&
      AMOUNT_FIELDS.every((field) => a.amounts[field] === b.amounts[field])));

export function GroupPage({ groupId }: { groupId: string }) {
  const group = useSessionGroup(groupId);
  const [figures, setFigures] = useState<Record<string, MemberFigures>>({});
  const report = useCallback<ReportFigures>(
    (parentMarket, next) =>
      setFigures((known) => (sameFigures(known[parentMarket], next) ? known : { ...known, [parentMarket]: next })),
    [],
  );

  if (group.data === null) {
    return (
      <PageColumn>
        <PageMessage title="No group found" hint="There is no session group with this id." />
      </PageColumn>
    );
  }

  if (group.data === undefined) {
    return (
      <PageColumn>
        {group.isError ? (
          <PageMessage
            title="Could not load this group"
            hint="Something went wrong on our side. Try again in a moment."
          />
        ) : (
          <div className="fs-skeleton h-9 w-3/5 max-w-120" aria-busy />
        )}
      </PageColumn>
    );
  }

  return (
    <PageColumn>
      <h1 className="text-fs-text-primary text-2xl font-semibold">{group.data.title}</h1>
      <GroupTotals members={group.data.parentMarkets.map((parentMarket) => figures[parentMarket])} />
      {group.data.parentMarkets.map((parentMarket) => (
        <GroupMember key={parentMarket} parentMarket={parentMarket} report={report} />
      ))}
    </PageColumn>
  );
}

/** Each member converted to collateral at its own outcome count, then summed; shown once every member is read. */
function GroupTotals({ members }: { members: (MemberFigures | undefined)[] }) {
  if (members.some((member) => member?.state === "failed")) {
    return (
      <p className="text-fs-text-secondary mt-4 text-sm">
        Could not read every session&apos;s figures, so the group totals are not shown.
      </p>
    );
  }
  const read = members.flatMap((member) => (member?.state === "read" ? [member] : []));
  if (read.length < members.length) return <div className="fs-skeleton mt-4 h-6 w-2/5" aria-busy />;

  const totals = groupAmounts(read.map((member) => member.amounts));
  const symbol = read[0]?.symbol ?? null;
  const traded = read.some((member) => member.traded);
  const stats: [string, number][] = [
    ["Volume", totals.volume],
    ["Notional volume", totals.notional],
    ...(traded
      ? ([
          ["Your cost", totals.cost],
          ["Your positions", totals.positions],
          ["Your P&L", totals.pnl],
        ] as [string, number][])
      : []),
  ];

  return (
    <div className="mt-4 flex flex-col gap-1">
      <dl className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Group totals">
        {stats.map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="type-caption text-fs-text-secondary">{label}</dt>
            <dd className="text-fs-text-primary text-sm tabular-nums">{approxCollateral(value, symbol)}</dd>
          </div>
        ))}
      </dl>
      {read.some((member) => member.partial) ? (
        <p className="type-caption text-fs-text-secondary">Excludes positions whose P&amp;L could not be worked out.</p>
      ) : null}
    </div>
  );
}

/** One member, read and shown against its own session alone. */
function GroupMember({ parentMarket, report }: { parentMarket: string; report: ReportFigures }) {
  const session = useSession(parentMarket);
  const detail = session.data ?? undefined;

  useEffect(() => {
    if (session.isError || session.data === null) report(parentMarket, { state: "failed" });
  }, [parentMarket, report, session.isError, session.data]);

  if (detail === undefined) {
    return (
      <section className="mt-10">
        {session.isError || session.data === null ? (
          <p className="text-fs-text-secondary text-sm">Could not load this session. Reload in a moment.</p>
        ) : (
          <div className="fs-skeleton h-24" aria-busy />
        )}
      </section>
    );
  }

  return <MemberSection detail={detail} report={report} />;
}

/** The member's own figures in wei of its underlying; the visitor's are zero where they never traded in it. */
function memberFigures(
  detail: SessionDetail,
  stats: ReturnType<typeof useSessionStats>,
  trades: MyTrades,
): MemberFigures {
  if ((stats.isError && stats.data === undefined) || trades.status === "error") return { state: "failed" };
  if (stats.data === undefined || trades.status === "loading") return { state: "unread" };
  const ready = trades.status === "ready" ? trades : undefined;
  const positions = (ready?.positions ?? []).reduce(
    (sum, position) => (position.pnl.available ? sum + position.pnl.value : sum),
    0n,
  );
  return {
    state: "read",
    amounts: {
      session: detail,
      cost: ready?.total.cost ?? 0n,
      pnl: ready?.total.pnl ?? 0n,
      volume: stats.data.volumeUnderlying,
      notional: stats.data.volumeOutcome,
      positions,
    },
    traded: ready !== undefined,
    partial: (ready?.total.excluded ?? 0) > 0,
    symbol: detail.collateralSymbol,
  };
}

function MemberSection({ detail, report }: { detail: SessionDetail; report: ReportFigures }) {
  const stats = useSessionStats(detail.id);
  const trades = useMyTrades(detail);
  const chart = useSessionChart(detail);
  const resolution = useSessionResolution(resolutionRead(detail, sessionFactoryAddress()));
  const pools = useLiquidityPools(
    detail.setupComplete
      ? { parentMarket: detail.parentMarket, childMarkets: detail.options.map((o) => o.market) }
      : undefined,
  );
  const figures = memberFigures(detail, stats, trades);

  useEffect(() => report(detail.parentMarket, figures));

  const now = new Date();
  const base = sessionStatus(detail, now, pools.data ? sessionHasLiquidity(pools.data) : undefined, resolution.parent);
  // past its resolution date a member trades only while its pools hold liquidity, which a failed read cannot tell
  const status =
    base === "trading" && pools.isError && pools.data === undefined && resolutionOpened(detail.closesAt, now)
      ? "unknown"
      : base;
  const rows = groupRows([{ session: detail, resolution }]);
  const window =
    chart.data && groupChart([{ session: detail, status, data: chart.data }], Math.floor(now.getTime() / 1000))[0];

  return (
    <section className="mt-10 flex flex-col gap-4" aria-label={detail.name}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-fs-text-primary text-base font-semibold">
          <Link href={paths.market.getHref(detail.parentMarket)} className="hover:text-fs-accent">
            {detail.name}
          </Link>
        </h2>
        <StatusChip tone={statusChip[status].tone} label={statusChip[status].label} />
      </div>
      {chart.data && window ? (
        <SessionChart
          data={chart.data}
          startTime={window.startTime}
          endTime={window.endTime}
          noun={optionNoun(detail.itemNamePlural)}
        />
      ) : null}
      <ul className="border-fs-border rounded-fs divide-fs-border divide-y border">
        {rows.map((row) => (
          <EventRow
            key={row.option.market}
            session={detail}
            name={row.option.name}
            label={row.result && resultLabel(row.result)}
          />
        ))}
      </ul>
    </section>
  );
}

function EventRow({
  session,
  name,
  label,
}: {
  session: SessionDetail;
  name: string;
  label: ResultLabel | null | undefined;
}) {
  return (
    <li className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="text-fs-text-primary text-sm">{name}</span>
      <span className="flex items-center gap-3">
        {label ? <span className={`text-sm ${label.className}`}>{label.text}</span> : null}
        <span className="type-caption text-fs-text-secondary">{session.name}</span>
      </span>
    </li>
  );
}

function PageColumn({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-294 flex-col">{children}</div>;
}

"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import clsx from "clsx";

import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useSessionGroup, type SessionGroupMember } from "@/features/sessions/api/getSessionGroup";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import { approxCollateral } from "@/features/sessions/components/SessionMetricDialog";
import { SessionStat } from "@/features/sessions/components/SessionStat";
import type { SessionDetail } from "@/features/sessions/types";
import { optionNoun, optionNounSingular } from "@/features/sessions/utils/optionNoun";
import {
  DECISION_PRICE_DIGITS,
  decisionRows,
  groupChart,
  groupRows,
  type DecisionRow,
  type GroupAmounts,
  type GroupRow,
} from "@/features/sessions/utils/sessionGroup";
import { statusChip } from "@/features/sessions/utils/statusChip";

import { PageMessage } from "@/components/layout/PageMessage";
import { StatusChip } from "@/components/ui/StatusChip";

import ChartIcon from "@/assets/svg/chart-bar.svg";
import VolumeIcon from "@/assets/svg/tag-category.svg";

import { formatEstimate } from "@/utils/formatEstimate";
import { resultLabel } from "@/utils/sessionResults";

import { paths } from "@/config/paths";

import { groupTotals, memberFigures, type MemberFigures, type TotalsPart } from "./memberFigures";
import { useMemberStatus } from "./useMemberStatus";
import { useMyTrades } from "../../../market/[parentMarket]/_components/useMyTrades";

const SessionChart = dynamic(() => import("@/features/sessions/components/SessionChart").then((m) => m.SessionChart), {
  ssr: false,
  loading: () => <div className="fs-skeleton h-70 md:h-100" aria-busy />,
});

type Report = (parentMarket: string, figures: MemberFigures | "failed") => void;

/** Bigints compared by value, so a re-render with the same figures sets no state. */
const figuresKey = (figures: MemberFigures | "failed") =>
  figures === "failed"
    ? figures
    : JSON.stringify([figures.session.id, figures.market, figures.visitor], (_, value) =>
        typeof value === "bigint" ? value.toString() : value,
      );

export function GroupPage({ groupId }: { groupId: string }) {
  const group = useSessionGroup(groupId);
  const [figures, setFigures] = useState<Record<string, MemberFigures | "failed">>({});
  const [charted, setCharted] = useState(0);
  const report = useCallback<Report>(
    (parentMarket, next) =>
      setFigures((known) => {
        const was = known[parentMarket];
        return was !== undefined && figuresKey(was) === figuresKey(next) ? known : { ...known, [parentMarket]: next };
      }),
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
          <div className="flex flex-col gap-4" aria-busy>
            <div className="fs-skeleton h-9 w-3/5 max-w-120" />
            <div className="fs-skeleton h-72" />
          </div>
        )}
      </PageColumn>
    );
  }

  const { title, members } = group.data;
  const events = members.reduce((sum, member) => sum + member.outcomeCount, 0);
  const chartMember = members[Math.min(charted, members.length - 1)];

  return (
    <PageColumn>
      <header className="flex flex-col gap-3">
        <h1 className="type-h1 text-fs-text-primary text-balance">{title}</h1>
        <p className="text-fs-text-secondary text-sm">
          {events} events in {members.length} {members.length === 1 ? "session" : "sessions"}. Each session prices,
          trades and resolves on its own; prices compare only within a session.
        </p>
        <Totals members={members.map((member) => figures[member.parentMarket])} />
      </header>

      {chartMember ? (
        <section className="mt-10 flex flex-col gap-3" aria-label="Price history">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Session to chart">
            {members.map((member, index) => (
              <button
                key={member.parentMarket}
                type="button"
                role="tab"
                aria-selected={member === chartMember}
                onClick={() => setCharted(index)}
                className={clsx(
                  "rounded-fs border px-3 py-1.5 text-sm",
                  member === chartMember
                    ? "border-fs-accent text-fs-text-primary"
                    : "border-fs-border text-fs-text-secondary hover:text-fs-text-primary",
                )}
              >
                {member.name}
              </button>
            ))}
          </div>
          <MemberSession key={chartMember.parentMarket} member={chartMember}>
            {(detail) => <MemberChart detail={detail} />}
          </MemberSession>
        </section>
      ) : null}

      <section className="bg-fs-surface rounded-fs mt-10 flex flex-col" aria-label="Events">
        {members.map((member) => (
          <MemberSession key={member.parentMarket} member={member} onFailed={report}>
            {(detail) => <MemberBlock detail={detail} report={report} />}
          </MemberSession>
        ))}
      </section>
    </PageColumn>
  );
}

const signed = (value: number, symbol: string | null) =>
  `${value < 0 ? "−" : "+"}${formatEstimate(Math.abs(value), symbol)}`;

/** The group's figures: each member converted to collateral at its own outcome count, then summed. */
function Totals({ members }: { members: (MemberFigures | "failed" | undefined)[] }) {
  const totals = groupTotals(members);
  const symbol =
    members.find((member): member is MemberFigures => typeof member === "object")?.session.collateralSymbol ?? null;
  const stat = (label: string, Icon: typeof VolumeIcon, part: TotalsPart, shown: (amounts: GroupAmounts) => string) => (
    <SessionStat Icon={Icon} label={label} pending={part.state === "unread"}>
      {part.state === "read" ? shown(part.amounts) : "-"}
    </SessionStat>
  );

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2" role="group" aria-label="Group totals">
        {stat("Volume", VolumeIcon, totals.market, (amounts) => approxCollateral(amounts.volume, symbol))}
        {stat("Notional volume", VolumeIcon, totals.market, (amounts) => approxCollateral(amounts.notional, symbol))}
        {totals.visitor.state === "none" ? null : (
          <>
            {stat("Your cost", ChartIcon, totals.visitor, (amounts) => approxCollateral(amounts.cost, symbol))}
            {stat("Your positions", ChartIcon, totals.visitor, (amounts) =>
              approxCollateral(amounts.positions, symbol),
            )}
            {stat("Your P&L", ChartIcon, totals.visitor, (amounts) => signed(amounts.pnl, symbol))}
          </>
        )}
      </div>
      {totals.market.state === "failed" || totals.visitor.state === "failed" ? (
        <p className="type-caption text-fs-text-secondary">
          Could not read every session&apos;s figures, so the totals that need them are not shown.
        </p>
      ) : totals.partial ? (
        <p className="type-caption text-fs-text-secondary">Excludes positions whose P&amp;L could not be worked out.</p>
      ) : null}
    </div>
  );
}

/** Reads the member's session, and renders `children` once it is read. */
function MemberSession({
  member,
  onFailed,
  children,
}: {
  member: SessionGroupMember;
  onFailed?: Report;
  children: (detail: SessionDetail) => ReactNode;
}) {
  const session = useSession(member.parentMarket);
  const failed = session.data === null || (session.isError && session.data === undefined);

  useEffect(() => {
    if (failed) onFailed?.(member.parentMarket, "failed");
  }, [failed, member.parentMarket, onFailed]);

  if (session.data) return children(session.data);
  return failed ? (
    <p className="text-fs-text-secondary px-5 py-4 text-sm">Could not load {member.name}. Reload in a moment.</p>
  ) : (
    <div className="fs-skeleton m-5 h-24" aria-busy />
  );
}

function MemberChart({ detail }: { detail: SessionDetail }) {
  const now = new Date();
  const chart = useSessionChart(detail);
  const { status } = useMemberStatus(detail, now);

  if (chart.isError && chart.data === undefined) {
    return <p className="text-fs-text-secondary text-sm">Could not load the price history. Reload in a moment.</p>;
  }
  if (chart.data === undefined) return <div className="fs-skeleton h-70 md:h-100" aria-busy />;

  const [window] = groupChart([{ session: detail, status, data: chart.data }], Math.floor(now.getTime() / 1000));
  return window ? (
    <SessionChart
      data={chart.data}
      startTime={window.startTime}
      endTime={window.endTime}
      noun={optionNoun(detail.itemNamePlural)}
    />
  ) : null;
}

/** One member's events under its own divider, ranked by its own decision prices. */
function MemberBlock({ detail, report }: { detail: SessionDetail; report: Report }) {
  const stats = useSessionStats(detail.id);
  const trades = useMyTrades(detail);
  const { status, resolution, prices, pricesFailed } = useMemberStatus(detail, new Date());
  const figures = memberFigures(detail, stats, trades);

  useEffect(() => report(detail.parentMarket, figures));

  const events = new Map(groupRows([{ session: detail, resolution }]).map((row) => [row.outcomeIndex, row]));
  const ranked = decisionRows([{ session: detail, status, prices }]);
  const count = detail.outcomeCount;

  return (
    <div className="border-fs-border flex flex-col border-t first:border-t-0" aria-label={detail.name} role="group">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-5 pb-3">
        <h2 className="text-fs-text-primary text-base font-semibold">
          <Link href={paths.market.getHref(detail.parentMarket)} className="hover:text-fs-accent">
            {detail.name}
          </Link>
        </h2>
        <span className="type-caption text-fs-text-secondary">
          {count} {count === 1 ? optionNounSingular(detail.itemName) : optionNoun(detail.itemNamePlural)}
        </span>
        <StatusChip tone={statusChip[status].tone} label={statusChip[status].label} />
      </div>
      {pricesFailed ? (
        <p className="type-caption text-fs-text-secondary px-5 pb-2">
          Could not read this session&apos;s decision prices. Reload in a moment.
        </p>
      ) : null}
      <ol className="flex flex-col pb-2">
        {ranked.map((decision) => {
          const event = events.get(decision.outcomeIndex);
          return event ? (
            <EventRow key={event.option.market} session={detail} event={event} decision={decision} />
          ) : null;
        })}
      </ol>
    </div>
  );
}

function EventRow({ session, event, decision }: { session: SessionDetail; event: GroupRow; decision: DecisionRow }) {
  const label = event.result ? resultLabel(event.result) : null;
  const flags = [decision.illiquid && "No liquidity", decision.closed && "Not trading"].filter(Boolean).join(" · ");

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2.5">
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="size-2 flex-none rounded-full" style={{ backgroundColor: event.option.color }} aria-hidden />
        <span className="text-fs-text-primary min-w-0 text-sm wrap-break-word">{event.option.name}</span>
        {decision.leading ? <StatusChip tone="done" label="Leading in this session" /> : null}
        {label ? <span className={clsx("text-sm", label.className)}>{label.text}</span> : null}
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        {flags ? <span className="type-caption text-fs-tone-warning-text">{flags}</span> : null}
        <span className="type-caption text-fs-text-secondary">{session.name}</span>
        <span className="text-fs-text-primary text-sm tabular-nums">
          {decision.price === null
            ? "-"
            : formatEstimate(decision.price, session.collateralSymbol, DECISION_PRICE_DIGITS)}
        </span>
      </span>
    </li>
  );
}

function PageColumn({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-294 flex-col">{children}</div>;
}

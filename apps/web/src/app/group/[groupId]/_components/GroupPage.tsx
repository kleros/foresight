"use client";

import { useCallback, useState, type ReactNode } from "react";

import clsx from "clsx";
import { useAccount } from "wagmi";

import { useSessionGroup } from "@/features/sessions/api/getSessionGroup";
import { approxCollateral } from "@/features/sessions/components/SessionMetricDialog";

import { PageMessage } from "@/components/layout/PageMessage";

import { formatEstimate } from "@/utils/formatEstimate";

import { GroupMember, type ReportFigures } from "./GroupMember";
import { figuresKey, groupTotals, type GroupTotals, type MemberFigures, type TotalsPart } from "./memberFigures";

/** @param groupId the indexer's group id; null where the address named none. */
export function GroupPage({ groupId }: { groupId: string | null }) {
  const group = useSessionGroup(groupId ?? undefined);
  const { address } = useAccount();
  const [figures, setFigures] = useState<Record<string, MemberFigures | "failed" | undefined>>({});
  const report = useCallback<ReportFigures>(
    (sessionId, next) =>
      setFigures((current) =>
        figuresKey(current[sessionId]) === figuresKey(next) ? current : { ...current, [sessionId]: next },
      ),
    [],
  );

  if (groupId === null || group.data === null) {
    return (
      <PageColumn>
        <PageMessage title="No group found" hint="There is no session group at this address." />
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
            <div className="fs-skeleton h-24" />
            <div className="fs-skeleton h-72" />
          </div>
        )}
      </PageColumn>
    );
  }

  const { title, members } = group.data;
  const totals = groupTotals(members.map((member) => figures[member.id]));
  return (
    <PageColumn>
      <header className="flex flex-col gap-2">
        <h1 className="type-h1 text-fs-text-primary min-w-0 text-balance wrap-break-word">{title}</h1>
        <p className="text-fs-text-secondary text-sm">
          {members.length} {members.length === 1 ? "session" : "sessions"}, each priced and resolved on its own.
        </p>
      </header>
      <Totals totals={totals} connected={Boolean(address)} />
      <div className="flex flex-col gap-6">
        {members.map((member) => (
          <GroupMember key={member.id} member={member} onFigures={report} />
        ))}
      </div>
    </PageColumn>
  );
}

function PageColumn({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-294 min-w-0 flex-col gap-6">{children}</div>;
}

const signed = (value: number, symbol: string | null) => {
  const sign = value >= 0.005 ? "+" : value <= -0.005 ? "-" : "";
  return `~${sign}${formatEstimate(Math.abs(value), symbol)}`;
};

const toneOf = (value: number) =>
  value >= 0.005 ? "text-fs-tone-success-text" : value <= -0.005 ? "text-fs-tone-error-text" : "text-fs-text-primary";

const NOT_READ: Record<Exclude<TotalsPart["state"], "read">, string> = {
  unread: "Loading",
  failed: "Could not read every session. Reload in a moment.",
  none: "You have not traded in this group.",
};

function Totals({ totals: { symbol, market, visitor }, connected }: { totals: GroupTotals; connected: boolean }) {
  return (
    <section
      aria-label="Group totals"
      className="bg-fs-surface rounded-fs border-fs-border grid gap-4 border p-4 md:grid-cols-2 md:p-6"
    >
      <Part title="Market" part={market}>
        {(amounts) => (
          <>
            <Figure label="Volume">{approxCollateral(amounts.volume, symbol)}</Figure>
            <Figure label="Notional volume">{approxCollateral(amounts.notional, symbol)}</Figure>
          </>
        )}
      </Part>
      {connected ? (
        <Part
          title="Your trades"
          part={visitor}
          note="Open sessions: held tokens at pool prices. Resolved: what they pay."
        >
          {(amounts) => (
            <>
              <Figure label="Put in">{approxCollateral(amounts.cost, symbol)}</Figure>
              <Figure label="Positions">{approxCollateral(amounts.positions, symbol)}</Figure>
              <Figure label="P&L" className={toneOf(amounts.pnl)}>
                {signed(amounts.pnl, symbol)}
              </Figure>
            </>
          )}
        </Part>
      ) : (
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="type-label text-fs-text-secondary">Your trades</h2>
          <p className="text-fs-text-secondary text-sm">Connect a wallet to see your trades.</p>
        </div>
      )}
    </section>
  );
}

function Part({
  title,
  part,
  note,
  children,
}: {
  title: string;
  part: TotalsPart;
  note?: string;
  children: (amounts: Extract<TotalsPart, { state: "read" }>["amounts"]) => ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h2 className="type-label text-fs-text-secondary">{title}</h2>
      {part.state === "read" ? (
        <>
          <dl className="flex flex-wrap gap-x-6 gap-y-2">{children(part.amounts)}</dl>
          {note ? <p className="type-caption text-fs-text-secondary">{note}</p> : null}
          {part.partial ? (
            <p className="type-caption text-fs-text-secondary">
              Leaves out what could not be valued yet: a side with no pool price, or a result still to come.
            </p>
          ) : null}
        </>
      ) : part.state === "unread" ? (
        <div className="fs-skeleton h-10" aria-busy aria-label={NOT_READ.unread} />
      ) : (
        <p className="text-fs-text-secondary text-sm">{NOT_READ[part.state]}</p>
      )}
    </div>
  );
}

function Figure({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="type-caption text-fs-text-secondary">{label}</dt>
      <dd className={clsx("text-base font-semibold tabular-nums", className ?? "text-fs-text-primary")}>{children}</dd>
    </div>
  );
}

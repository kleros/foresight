"use client";

import dynamic from "next/dynamic";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import { useAccount } from "wagmi";

import { GroupEstimateCsv } from "@/features/predict/components/GroupEstimateCsv";
import { useEstimateHydration } from "@/features/predict/hooks/useEstimateHydration";
import { sessionKey } from "@/features/resolution/api/useSessionResolution";
import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import { useSessionGroup } from "@/features/sessions/api/getSessionGroup";
import type { SessionChartData } from "@/features/sessions/types";
import { optionNoun, optionNounSingular } from "@/features/sessions/utils/optionNoun";
import {
  groupChart,
  groupColors,
  groupStatus,
  groupTitle,
  type ChartMember,
} from "@/features/sessions/utils/sessionGroup";

import { PageMessage } from "@/components/layout/PageMessage";

import { sessionFactoryAddress } from "@/config/contracts";

import { ParticipateSection } from "@/app/market/[parentMarket]/_components/ParticipateSection";

import { GroupAdvanced } from "./GroupAdvanced";
import { GroupHeader, YourTrades } from "./GroupHeader";
import { GroupPredictCard } from "./GroupPredictCard";
import { GroupRedeemPopup } from "./GroupRedeemPopup";
import { GroupTradeHistory } from "./GroupTradeHistory";
import { MemberEvents, type MemberRead, type ReportRead } from "./MemberEvents";
import { figuresKey, groupTotals } from "./memberFigures";

const SessionChart = dynamic(() => import("@/features/sessions/components/SessionChart").then((m) => m.SessionChart), {
  ssr: false,
  loading: () => <ChartSkeleton />,
});

/** Every field is a query's own data, a primitive or figures compared by value. */
const sameRead = (a: MemberRead | undefined, b: MemberRead) =>
  a !== undefined &&
  a.detail === b.detail &&
  a.failed === b.failed &&
  a.status === b.status &&
  a.chart === b.chart &&
  a.chartFailed === b.chartFailed &&
  a.marketUnknown === b.marketUnknown &&
  a.hasLiquidity === b.hasLiquidity &&
  a.parentInvalid === b.parentInvalid &&
  resultsKey(a.results) === resultsKey(b.results) &&
  JSON.stringify(a.marketEstimates) === JSON.stringify(b.marketEstimates) &&
  figuresKey(a.figures) === figuresKey(b.figures);

/** The parent's payouts and each option's result; the winners follow from them and the detail. */
const resultsKey = (results: MemberRead["results"]) =>
  results ? JSON.stringify([results.invalidPayouts, results.options]) : "";

/** @param groupId the indexer's group id; null where the address named none. */
export function GroupPage({ groupId }: { groupId: string | null }) {
  const group = useSessionGroup(groupId ?? undefined);
  const { address } = useAccount();
  const indexerBehind = useIndexerBehind();
  useEstimateHydration();
  const [reads, setReads] = useState<Record<string, MemberRead | undefined>>({});
  const report = useCallback<ReportRead>(
    (memberId, next) =>
      setReads((current) => (sameRead(current[memberId], next) ? current : { ...current, [memberId]: next })),
    [],
  );
  const memberReads = (group.data?.members ?? []).map((member) => reads[member.id]);
  const details = memberReads.flatMap((read) => (read?.detail ? [read.detail] : []));
  const colors = useStable(groupColors(details), sameColors);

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
            <div className="fs-skeleton h-5 w-2/5 max-w-80" />
            <div className="fs-skeleton h-72" />
          </div>
        )}
      </PageColumn>
    );
  }

  const { members } = group.data;
  const settled = memberReads.every((read) => read?.failed || read?.status !== undefined);
  const statuses = memberReads.flatMap((read) => (read?.status ? [read.status] : []));
  const status = settled ? groupStatus(statuses) : undefined;
  const totals = groupTotals(memberReads.map((read) => (read?.failed ? "failed" : read?.figures)));
  const noun = optionNoun(details[0]?.itemNamePlural ?? null);
  const allRead = details.length === members.length;

  return (
    <PageColumn>
      <GroupHeader
        title={groupTitle(group.data.title, allRead ? details : [])}
        status={status}
        members={details}
        memberCount={members.length}
        totals={totals}
        results={Object.fromEntries(
          memberReads.flatMap((read) => (read?.detail ? [[read.detail.id, read.results]] : [])),
        )}
        colors={colors}
        redeem={
          <GroupRedeemPopup
            indexerBehind={indexerBehind !== false}
            members={members.map((member, position) => {
              const read = memberReads[position];
              const detail = read?.detail;
              return {
                id: member.id,
                session: detail && sessionKey(detail.id, sessionFactoryAddress()),
                unread: read?.failed ?? false,
                title: detail?.name,
                parentMarket: detail?.parentMarket,
                options: detail?.options ?? [],
                resolved: read?.status === "resolved",
                parentInvalid: read?.parentInvalid ?? false,
              };
            })}
          />
        }
      />
      <GroupChart reads={memberReads} colors={colors} noun={noun} />
      <section
        aria-label={`Every ${optionNounSingular(details[0]?.itemName ?? null)} in this group`}
        className="mt-12 flex flex-col gap-4"
      >
        {details[0] ? <ParticipateSection session={details[0]} /> : null}
        {members.map((member) => (
          <MemberEvents key={member.id} member={member} groupStatus={status} colors={colors} onRead={report} />
        ))}
        <GroupEstimateCsv
          questions={memberReads.flatMap((read) =>
            read?.detail
              ? [
                  {
                    parentMarket: read.detail.parentMarket,
                    question: read.detail.question,
                    scales: read.detail.options,
                    marketEstimates: read.marketEstimates,
                  },
                ]
              : [],
          )}
          noun={noun}
          isDisabled={status !== "trading"}
        />
        <GroupPredictCard
          groupId={group.data.id}
          reads={memberReads}
          readsById={Object.fromEntries(memberReads.flatMap((read) => (read?.detail ? [[read.detail.id, read]] : [])))}
        />
        <YourTrades part={totals.visitor} symbol={totals.symbol} connected={Boolean(address)} />
        <GroupTradeHistory groupId={group.data.id} sessions={members.map((member) => member.id)} details={details} />
      </section>
      <GroupAdvanced members={details} />
    </PageColumn>
  );
}

/** One chart over every member's events, once each member's history is read or has failed. */
function GroupChart({
  reads,
  colors,
  noun,
}: {
  reads: readonly (MemberRead | undefined)[];
  colors: Readonly<Record<string, string>>;
  noun: string;
}) {
  const charted = useStable(
    reads.flatMap((read): ChartMember[] =>
      read?.detail && read.status && read.chart
        ? [{ session: read.detail, status: read.status, data: read.chart }]
        : [],
    ),
    sameMembers,
  );
  const chart = useMemo(
    () => groupChart(charted.map((member) => ({ ...member, data: recolored(member.data, colors) }))),
    [charted, colors],
  );
  const missing = reads.filter((read) => read?.failed || read?.chartFailed).length;
  if (charted.length + missing < reads.length) return <ChartSkeleton />;
  return (
    <>
      {missing > 0 ? (
        <p className="text-fs-text-secondary mt-6 text-sm">
          {chart ? "Could not load the price history of every question." : "Could not load the price history."} Reload
          in a moment.
        </p>
      ) : null}
      {chart ? (
        <SessionChart data={chart.data} startTime={chart.startTime} endTime={chart.endTime} noun={noun} />
      ) : null}
    </>
  );
}

/** `value` as first seen until `same` says it differs, so a rebuilt but equal value keeps its identity. */
function useStable<T>(value: T, same: (kept: T, next: T) => boolean): T {
  const kept = useRef(value);
  if (!same(kept.current, value)) kept.current = value;
  return kept.current;
}

const sameColors = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Compares what `groupChart` reads of a session by value: a refetch rebuilds the detail and its Dates. */
const sameMembers = (a: readonly ChartMember[], b: readonly ChartMember[]) =>
  a.length === b.length && a.every((member, i) => b[i] !== undefined && sameMember(member, b[i]));

const sameMember = (a: ChartMember, b: ChartMember) =>
  a.session.id === b.session.id &&
  a.session.openedAt.getTime() === b.session.openedAt.getTime() &&
  a.session.closesAt?.getTime() === b.session.closesAt?.getTime() &&
  a.status === b.status &&
  a.data === b.data;

const recolored = (data: SessionChartData, colors: Readonly<Record<string, string>>): SessionChartData =>
  data.map((series) => ({
    ...series,
    option: { ...series.option, color: colors[series.option.market.toLowerCase()] ?? series.option.color },
  }));

function PageColumn({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-294 min-w-0 flex-col">{children}</div>;
}

function ChartSkeleton() {
  return (
    <div className="mt-6 flex flex-col gap-2" aria-busy>
      <div className="fs-skeleton h-6 w-40" />
      <div className="fs-skeleton h-70 md:h-100" />
    </div>
  );
}

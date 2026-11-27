"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";

import { sessionHasLiquidity, useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { resultLabel, type ResultLabel } from "@/features/resolution/utils/resultLabel";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useSessionGroup } from "@/features/sessions/api/getSessionGroup";
import type { SessionDetail } from "@/features/sessions/types";
import { optionNoun } from "@/features/sessions/utils/optionNoun";
import { groupChart, groupRows } from "@/features/sessions/utils/sessionGroup";
import { statusChip } from "@/features/sessions/utils/statusChip";
import { sessionStatus } from "@/features/sessions/utils/toSessionDetail";

import { PageMessage } from "@/components/layout/PageMessage";
import { StatusChip } from "@/components/ui/StatusChip";

import { sessionFactoryAddress } from "@/config/contracts";
import { paths } from "@/config/paths";

import { resolutionRead } from "../../../market/[parentMarket]/_components/resolutionRead";

const SessionChart = dynamic(() => import("@/features/sessions/components/SessionChart").then((m) => m.SessionChart), {
  ssr: false,
});

export function GroupPage({ groupId }: { groupId: string }) {
  const group = useSessionGroup(groupId);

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
      {group.data.parentMarkets.map((parentMarket) => (
        <GroupMember key={parentMarket} parentMarket={parentMarket} />
      ))}
    </PageColumn>
  );
}

/** One member, read and shown against its own session alone. */
function GroupMember({ parentMarket }: { parentMarket: string }) {
  const session = useSession(parentMarket);
  const detail = session.data ?? undefined;
  const chart = useSessionChart(detail);
  const resolution = useSessionResolution(resolutionRead(detail, sessionFactoryAddress()));
  const pools = useLiquidityPools(
    detail?.setupComplete
      ? { parentMarket: detail.parentMarket, childMarkets: detail.options.map((o) => o.market) }
      : undefined,
  );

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

  const now = new Date();
  const status = sessionStatus(
    detail,
    now,
    pools.data ? sessionHasLiquidity(pools.data) : undefined,
    resolution.parent,
  );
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

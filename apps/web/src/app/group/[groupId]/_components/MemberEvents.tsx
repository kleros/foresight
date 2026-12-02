"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";

import { useAccount } from "wagmi";

import { sessionHasLiquidity, useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices } from "@/features/liquidity/api/getParentPrices";
import { snapEstimate } from "@/features/predict/utils/estimates";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import type { OptionRealisedPnl } from "@/features/resolution/utils/realisedPnl";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import { useSessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import { AnswerChip, answerText } from "@/features/sessions/components/AnswerChip";
import { useRenderAtClose } from "@/features/sessions/hooks/useRenderAtClose";
import type { SessionChartData, SessionDetail, SessionOption, SessionStatus } from "@/features/sessions/types";
import { estimatesAt } from "@/features/sessions/utils/estimatesAt";
import { latestEstimates } from "@/features/sessions/utils/latestEstimates";
import { optionNoun } from "@/features/sessions/utils/optionNoun";
import { decisionRows, formatDecisionPrice, type DecisionRow } from "@/features/sessions/utils/sessionGroup";
import { statusChip } from "@/features/sessions/utils/statusChip";
import { resolutionOpened, sessionStatus } from "@/features/sessions/utils/toSessionDetail";

import { StatusChip } from "@/components/ui/StatusChip";

import { sessionResults, type SessionResults } from "@/utils/sessionResults";

import { executorAddress } from "@/lib/trade-executor/executor";

import { sessionFactoryAddress, tradeExecutorFactoryAddress } from "@/config/contracts";
import { paths } from "@/config/paths";

import { OptionCard } from "@/app/market/[parentMarket]/_components/OptionCard";
import { resolutionRead } from "@/app/market/[parentMarket]/_components/resolutionRead";
import { useOptionPositions } from "@/app/market/[parentMarket]/_components/useOptionPositions";
import { traded } from "@/app/market/[parentMarket]/_components/useRealisedPnl";

import { memberFigures, type MemberFigures } from "./memberFigures";
import { useSettlement } from "./useSettlement";

/** What the page combines across members: the chart, the status and the totals. */
export interface MemberRead {
  detail: SessionDetail | undefined;
  /** The member's session could not be read, or the indexer holds none. */
  failed: boolean;
  status: SessionStatus | undefined;
  chart: SessionChartData | undefined;
  chartFailed: boolean;
  figures: MemberFigures | "failed" | undefined;
  /** Where each option's market sits, on its grid, keyed by lowercase market. */
  marketEstimates: Readonly<Record<string, number | undefined>>;
  /** True while the market numbers are loading or failed; an empty `marketEstimates` says nothing then. */
  marketUnknown: boolean;
  /** Whether any of the member's pools holds liquidity; undefined until the pools are read. */
  hasLiquidity: boolean | undefined;
  /** The parent resolved INVALID, so its outcome tokens pay a refund. */
  parentInvalid: boolean;
  /** Each option's result once the parent resolved; undefined until then. */
  results?: SessionResults<SessionOption>;
}

export type ReportRead = (memberId: string, read: MemberRead) => void;

export function MemberEvents({
  member,
  groupStatus,
  colors,
  onRead,
}: {
  member: SessionGroup["members"][number];
  /** The group's one status; the label shows the member's own only where it differs. */
  groupStatus: SessionStatus | undefined;
  /** The group's colour for each event, keyed by lowercase market. */
  colors: Readonly<Record<string, string>>;
  onRead: ReportRead;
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
    { poll: resolutionOpened(detail?.closesAt ?? null, now) },
  );
  const prices = useParentPrices(pools.data?.session);
  const read = resolutionRead(detail, sessionFactoryAddress());
  const resolution = useSessionResolution(read);
  const chart = useSessionChart(detail);
  const positions = useOptionPositions(detail);
  const factory = tradeExecutorFactoryAddress();
  const ledger = useSessionLedger(detail?.id, address && factory ? executorAddress(factory, address) : undefined);
  const settlement = useSettlement(address, read, resolution.parent);
  useRenderAtClose(detail?.closesAt);

  const failed = session.data === null || session.isError;
  const hasLiquidity = pools.data ? sessionHasLiquidity(pools.data) : undefined;
  const status = detail && sessionStatus(detail, now, hasLiquidity, resolution.parent);
  const parent = resolution.parent;
  const parentInvalid = parent !== undefined && !(parent instanceof Error) && parent.resolved && parent.invalid;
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
  const results = detail && sessionResults(resolution.parent, resolution.children, detail.options);
  const settlementPnl = settlement.data?.pnl;
  const estimates: Record<string, number | undefined> =
    detail && chart.data
      ? Object.fromEntries(
          Object.entries(
            results && detail.closesAt
              ? estimatesAt(chart.data, Math.floor(detail.closesAt.getTime() / 1000))
              : latestEstimates(chart.data),
          ).flatMap(([market, value]) => {
            const option = detail.options.find((each) => each.market.toLowerCase() === market.toLowerCase());
            return option ? [[option.market.toLowerCase(), snapEstimate(value, option)]] : [];
          }),
        )
      : {};
  useEffect(() =>
    onRead(member.id, {
      detail,
      failed,
      status,
      chart: chart.data,
      chartFailed: chart.isError,
      figures,
      marketEstimates: estimates,
      marketUnknown: chart.isPending || chart.isError,
      hasLiquidity,
      parentInvalid,
      results,
    }),
  );

  if (failed) {
    return (
      <p className="text-fs-text-secondary text-sm">
        Could not load one of this group&apos;s questions. Try again in a moment.
      </p>
    );
  }
  if (!detail || !status) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <div className="fs-skeleton h-5 w-2/5" />
        <div className="fs-skeleton h-14" />
        <div className="fs-skeleton h-14" />
      </div>
    );
  }

  const noun = optionNoun(detail.itemNamePlural);
  const pricesFailed = pools.isError || prices.isError;
  const priced = pricesFailed
    ? undefined
    : prices.data?.flatMap(({ outcomeIndex, price, liquidity }) =>
        price === null ? [] : [{ outcomeIndex, price, liquidity }],
      );
  const decisions = priced ? decisionRows([{ session: detail, status, prices: priced }]) : [];
  const decisionOf = (outcomeIndex: number) => decisions.find((decision) => decision.outcomeIndex === outcomeIndex);
  const estimateOf = (option: (typeof detail.options)[number]) => estimates[option.market.toLowerCase()];
  const ranked = [...detail.options].sort((a, b) => {
    const ea = estimateOf(a);
    const eb = estimateOf(b);
    if (ea === undefined || eb === undefined) return ea === eb ? 0 : ea === undefined ? 1 : -1;
    return eb - ea;
  });
  const closed = status === "closed" || status === "resolved";
  const answers =
    results?.winners.flatMap((option) => {
      const answer = answerText(results.options[option.market.toLowerCase()]);
      return answer ? [{ option, answer }] : [];
    }) ?? [];

  return (
    <section aria-label={detail.question} className="flex flex-col gap-3 not-first:mt-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-fs-text-primary min-w-0 text-lg font-semibold text-pretty wrap-break-word">
          {detail.question}
        </h2>
        <span className="type-label text-fs-text-secondary whitespace-nowrap">
          {detail.outcomeCount} {noun}
        </span>
        {status !== groupStatus ? <StatusChip tone={statusChip[status].tone} label={statusChip[status].label} /> : null}
        <Link
          href={paths.market.getHref(detail.parentMarket)}
          className="type-label text-fs-accent ml-auto whitespace-nowrap hover:underline"
        >
          Trade wallet &amp; liquidity
        </Link>
      </div>
      {parentInvalid ? (
        <div className="flex">
          <StatusChip tone="attention" label="Invalid" />
        </div>
      ) : answers.length > 0 ? (
        <ul aria-label={`${detail.question}: results`} className="flex flex-wrap items-center gap-1.5">
          {answers.map(({ option, answer }) => (
            <li key={option.market} className="flex max-w-full min-w-0">
              <AnswerChip
                name={option.name}
                answer={answer}
                color={colors[option.market.toLowerCase()] ?? option.color}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {pricesFailed ? (
        <p className="text-fs-text-secondary text-sm">Could not read the decision prices for this question.</p>
      ) : null}
      <ol aria-label={`${detail.question}: ${noun} by market estimate`} className="flex flex-col gap-3">
        {ranked.map((option) => (
          <li key={option.market}>
            <OptionCard
              option={{ ...option, color: colors[option.market.toLowerCase()] ?? option.color }}
              parentMarket={detail.parentMarket}
              status={status}
              marketEstimate={estimates[option.market.toLowerCase()]}
              isMarketPending={chart.isPending}
              isMarketUnavailable={chart.isError}
              position={positions[option.market.toLowerCase()]}
              collateralDecimals={detail.collateralDecimals ?? undefined}
              result={results?.options[option.market.toLowerCase()]}
              pnl={settledPnl(settlementPnl?.options[option.outcomeIndex])}
              aside={
                <Flags
                  illiquid={
                    !pricesFailed &&
                    prices.data?.find((price) => price.outcomeIndex === option.outcomeIndex)?.liquidity === 0n
                  }
                  closed={closed}
                />
              }
              details={
                <DecisionPrice
                  decision={decisionOf(option.outcomeIndex)}
                  pending={!pricesFailed && priced === undefined}
                  symbol={detail.collateralSymbol}
                />
              }
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

function Flags({ illiquid, closed }: { illiquid: boolean; closed: boolean }) {
  return (
    <>
      {illiquid ? <Flag>No liquidity</Flag> : null}
      {closed ? <Flag>Not trading</Flag> : null}
    </>
  );
}

/** The option's decision price, labelled in the panel as the slider labels the market. */
function DecisionPrice({
  decision,
  pending,
  symbol,
}: {
  decision: DecisionRow | undefined;
  pending: boolean;
  symbol: string | null;
}) {
  return (
    <p className="type-label flex flex-wrap items-baseline justify-between gap-x-4">
      <span className="text-fs-text-secondary">Decision price</span>
      <span data-testid="decision-price" className="text-fs-text-secondary whitespace-nowrap tabular-nums">
        {decision ? (
          <>
            <span className="text-fs-text-primary font-semibold">{formatDecisionPrice(decision.price)}</span>
            {symbol ? ` ${symbol}` : ""}
          </>
        ) : pending ? (
          "…"
        ) : (
          "No price"
        )}
      </span>
    </p>
  );
}

function Flag({ children }: { children: ReactNode }) {
  return (
    <span className="border-fs-border text-fs-text-secondary rounded-full border px-1.5 text-xs whitespace-nowrap">
      {children}
    </span>
  );
}

/** An option's P&L once its result is in and the visitor traded it, as the session page shows it. */
const settledPnl = (option: OptionRealisedPnl | undefined) =>
  option?.status === "settled" && traded(option) ? option : undefined;

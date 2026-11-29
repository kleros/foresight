"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";

import { isAddress } from "viem";

import { LiquidityBanner } from "@/features/liquidity/components/LiquidityBanner";
import { LiquidityDialog } from "@/features/liquidity/components/LiquidityDialog";
import { LiquiditySection } from "@/features/liquidity/components/LiquiditySection";
import { useSessionLiquidity } from "@/features/liquidity/hooks/useSessionLiquidity";
import { EstimateActions } from "@/features/predict/components/EstimateActions";
import { EstimateCsvDialog } from "@/features/predict/components/EstimateCsvDialog";
import { useEstimateHydration } from "@/features/predict/hooks/useEstimateHydration";
import { snapEstimate } from "@/features/predict/utils/estimates";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { usePoolBalances, useSDaiUsdPrice } from "@/features/sessions/api/getPoolBalances";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useGroupOf } from "@/features/sessions/api/getSessionGroup";
import { sessionStatsKey, useSessionStats } from "@/features/sessions/api/getSessionStats";
import { useRenderAtClose } from "@/features/sessions/hooks/useRenderAtClose";
import { estimatesAt } from "@/features/sessions/utils/estimatesAt";
import { latestEstimates } from "@/features/sessions/utils/latestEstimates";
import { optionNoun, optionNounSingular } from "@/features/sessions/utils/optionNoun";
import { resolutionOpened, sessionStatus } from "@/features/sessions/utils/toSessionDetail";
import { executorKeyPrefix, useExecutor } from "@/features/trade-executor/api/getExecutor";
import { fundsKeyPrefix } from "@/features/trade-executor/api/getFunds";
import { TradeWallet } from "@/features/trade-executor/components/TradeWallet/TradeWallet";

import { PageMessage } from "@/components/layout/PageMessage";

import { sessionResults } from "@/utils/sessionResults";

import { sessionFactoryAddress } from "@/config/contracts";
import { ADD_LIQUIDITY_PARAM } from "@/config/paths";

import { AdvancedSection } from "./AdvancedSection";
import { OptionCard } from "./OptionCard";
import { ParticipateSection } from "./ParticipateSection";
import { PredictCard } from "./PredictCard";
import { RedeemPopup } from "./RedeemPopup";
import { resolutionRead } from "./resolutionRead";
import { SessionHeader } from "./SessionHeader";
import { toWalletMarket } from "./toWalletMarket";
import { TradeHistory } from "./TradeHistory";
import { useOptionPositions } from "./useOptionPositions";
import { traded, useRealisedPnl } from "./useRealisedPnl";
import { realisedPnlKeyPrefix } from "./useTradeWalletRedeem";
import { walletRedeemKeyPrefix } from "./useWalletRedeem";

const SessionChart = dynamic(() => import("@/features/sessions/components/SessionChart").then((m) => m.SessionChart), {
  ssr: false,
  loading: () => <ChartSkeleton />,
});

export function MarketPage({ parentMarket }: { parentMarket: string }) {
  const session = useSession(parentMarket);
  const stats = useSessionStats(session.data?.id);
  const poolBalances = usePoolBalances(session.data?.id, stats.data?.pools);
  const usdPrice = useSDaiUsdPrice(session.data?.collateralToken);
  const chart = useSessionChart(session.data ?? undefined);
  const group = useGroupOf(session.data?.parentMarket);
  const positions = useOptionPositions(session.data ?? undefined);
  const read = resolutionRead(session.data ?? undefined, sessionFactoryAddress());
  const resolution = useSessionResolution(read);
  const pnl = useRealisedPnl(read, resolution.parent);
  useRenderAtClose(session.data?.closesAt);
  useEstimateHydration();
  const searchParams = useSearchParams();
  // "link": the add-liquidity link asked for the popup, which waits until the session's resolution date is read
  const [isAddingLiquidity, setAddingLiquidity] = useState<boolean | "link">(() =>
    searchParams?.has(ADD_LIQUIDITY_PARAM) ? "link" : false,
  );
  const tradeWallet = useExecutor();
  const liquidity = useSessionLiquidity({
    parentMarket: parentMarket as `0x${string}`,
    branches: session.data?.options.map(({ market, outcomeIndex, name }) => ({ market, outcomeIndex, name })) ?? [],
    closesAt: session.data?.closesAt ?? null,
    isReady: session.data?.setupComplete ?? false,
    // the header's Liquidity reads pool balances keyed under the stats; a seed may deploy the trade wallet, any run
    // may change the trade wallet's or the wallet's token balances, and a remove credits tokens to the realised P&L
    alsoReread: [
      sessionStatsKey(session.data?.id),
      executorKeyPrefix,
      fundsKeyPrefix,
      walletRedeemKeyPrefix,
      realisedPnlKeyPrefix,
    ],
    tradeWallet: tradeWallet.data,
    tradeWalletUnread: tradeWallet.isError && tradeWallet.data === undefined,
    rereadTradeWallet: () => void tradeWallet.refetch(),
  });

  if (!isAddress(parentMarket, { strict: false }) || session.data === null) {
    return (
      <PageColumn>
        <PageMessage title="No session found" hint="There is no session at this address." />
      </PageColumn>
    );
  }

  if (session.data === undefined) {
    return (
      <PageColumn>
        {session.isError ? (
          <PageMessage
            title="Could not load this session"
            hint="Something went wrong on our side. Try again in a moment."
          />
        ) : (
          <MarketPageSkeleton />
        )}
      </PageColumn>
    );
  }

  const detail = session.data;
  const now = new Date();
  const status = sessionStatus(detail, now, liquidity.hasLiquidity, resolution.parent);
  const results = sessionResults(resolution.parent, resolution.children, detail.options);
  const { recheckParent } = resolution;
  const { hasLiquidity } = liquidity;
  const recheckStatus =
    recheckParent && (async () => sessionStatus(detail, new Date(), hasLiquidity, await recheckParent()));
  // trading can outlast the resolution date; adding liquidity cannot (L7), nor outlast the parent's resolution
  const addsClosed = status === "resolved" || resolutionOpened(detail.closesAt, now);
  if (isAddingLiquidity === "link") setAddingLiquidity(!addsClosed);
  const noun = optionNoun(detail.itemNamePlural);
  const walletMarket = toWalletMarket(detail);
  const addLiquidityReason = !detail.setupComplete
    ? "The session is still being set up."
    : liquidity.pools.isError
      ? "Could not read the pools. Reload in a moment."
      : undefined;
  // the pool's number is an unbounded float; held on each option's grid so "at the market" is exact
  const onGrid = (raw: Record<string, number>) =>
    Object.fromEntries(
      detail.options.flatMap((option) => {
        const value = raw[option.market.toLowerCase()];
        return value === undefined ? [] : [[option.market.toLowerCase(), snapEstimate(value, option)]];
      }),
    ) as Record<string, number | undefined>;
  const marketEstimates = onGrid(chart.data ? latestEstimates(chart.data) : {});
  // a resolved card sets the answer against the price at the resolution date, where the chart ends
  const cardEstimates =
    results && chart.data && detail.closesAt
      ? onGrid(estimatesAt(chart.data, Math.floor(detail.closesAt.getTime() / 1000)))
      : marketEstimates;
  const optionPnl = (outcomeIndex: number) => {
    const option = pnl?.options[outcomeIndex];
    return option?.status === "settled" && traded(option) ? option : undefined;
  };

  return (
    <PageColumn>
      <SessionHeader
        session={detail}
        status={status}
        stats={stats.data}
        statsPending={stats.isPending}
        poolBalances={poolBalances.data}
        poolBalancesPending={poolBalances.isPending}
        usdPrice={usdPrice.data}
        results={results}
        pnl={pnl?.session}
        group={group.data ?? undefined}
        redeem={
          <RedeemPopup
            session={read}
            parent={resolution.parent}
            parentMarket={detail.parentMarket}
            options={detail.options}
            pnl={pnl}
            noun={noun}
          />
        }
      />
      {liquidity.hasLiquidity === false && !addsClosed ? (
        <LiquidityBanner reason={addLiquidityReason} onAdd={() => setAddingLiquidity(true)} />
      ) : null}
      {chart.isPending ? (
        <ChartSkeleton />
      ) : chart.isError ? (
        <p className="text-fs-text-secondary mt-6 text-sm">Could not load the price history. Reload in a moment.</p>
      ) : chart.data !== undefined ? (
        <SessionChart
          data={chart.data}
          startTime={Math.floor(detail.openedAt.getTime() / 1000)}
          endTime={status !== "trading" && detail.closesAt ? Math.floor(detail.closesAt.getTime() / 1000) : null}
          noun={noun}
        />
      ) : null}
      <section className="mt-12 flex flex-col gap-4">
        <ParticipateSection session={detail} />
        {detail.options.map((option) => (
          <OptionCard
            key={option.market}
            option={option}
            parentMarket={detail.parentMarket}
            status={status}
            marketEstimate={cardEstimates[option.market.toLowerCase()]}
            isMarketPending={chart.isPending}
            isMarketUnavailable={chart.isError}
            position={positions[option.market.toLowerCase()]}
            collateralDecimals={detail.collateralDecimals ?? undefined}
            result={results?.options[option.market.toLowerCase()]}
            pnl={optionPnl(option.outcomeIndex)}
          />
        ))}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <EstimateCsvDialog
            parentMarket={detail.parentMarket}
            scales={detail.options}
            marketEstimates={marketEstimates}
            noun={noun}
            isDisabled={status === "setting-up"}
          />
          <EstimateActions
            parentMarket={detail.parentMarket}
            scales={detail.options}
            marketEstimates={marketEstimates}
            isDisabled={status !== "trading"}
          />
        </div>
        <PredictCard
          session={detail}
          status={status}
          marketEstimates={marketEstimates}
          isMarketUnknown={chart.data === undefined}
          hasLiquidity={liquidity.hasLiquidity}
          recheckStatus={recheckStatus}
        />
        <TradeHistory session={detail} />
        {walletMarket ? <TradeWallet market={walletMarket} noun={optionNounSingular(detail.itemName)} /> : null}
        <AdvancedSection parentMarket={detail.parentMarket} />
        <LiquiditySection
          closed={addsClosed}
          reason={addLiquidityReason}
          onAdd={() => setAddingLiquidity(true)}
          names={liquidity.names}
          positions={liquidity.positions}
          positionsUnread={liquidity.positionsUnread}
          onRereadPositions={liquidity.rereadPositions}
          merge={liquidity.merge}
          run={liquidity.run}
        />
      </section>
      <LiquidityDialog
        // opens once the pools are read, which it plans against
        isOpen={isAddingLiquidity === true && liquidity.pools.data !== undefined}
        onClose={() => setAddingLiquidity(false)}
        names={liquidity.names}
        pools={liquidity.pools.data}
        owner={liquidity.owner}
        balances={liquidity.balances}
        chainTime={liquidity.chainTime}
        closed={addsClosed}
        tradeWallet={tradeWallet}
        run={liquidity.run}
      />
    </PageColumn>
  );
}

function PageColumn({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-294 flex-col">{children}</div>;
}

function ChartSkeleton() {
  return (
    <div className="mt-6 flex flex-col gap-2" aria-busy>
      <div className="fs-skeleton h-6 w-40" />
      <div className="fs-skeleton h-70 md:h-100" />
    </div>
  );
}

function MarketPageSkeleton() {
  return (
    <div className="flex flex-col" aria-busy>
      <div className="flex flex-col gap-4">
        <div className="fs-skeleton h-9 w-3/5 max-w-120" />
        <div className="fs-skeleton h-5 w-2/5 max-w-80" />
        <div className="fs-skeleton h-72" />
      </div>
      <div className="mt-12 flex flex-col gap-4">
        <div className="fs-skeleton h-7 w-40" />
        <div className="fs-skeleton h-24" />
        <div className="fs-skeleton h-14" />
        <div className="fs-skeleton h-14" />
        <div className="fs-skeleton h-14" />
      </div>
    </div>
  );
}

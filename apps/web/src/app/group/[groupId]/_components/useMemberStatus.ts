"use client";

import { formatEther } from "viem";

import { sessionHasLiquidity, useLiquidityPools, useParentPrices } from "@/features/liquidity/api/getLiquidityPools";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import type { SessionDetail, SessionStatus } from "@/features/sessions/types";
import type { DecisionPrice } from "@/features/sessions/utils/sessionGroup";
import { resolutionOpened, sessionStatus } from "@/features/sessions/utils/toSessionDetail";

import { sessionFactoryAddress } from "@/config/contracts";

import { resolutionRead } from "../../../market/[parentMarket]/_components/resolutionRead";

/** A member's status, resolution and decision prices, each read against its own session alone. */
export function useMemberStatus(detail: SessionDetail, now: Date) {
  const resolution = useSessionResolution(resolutionRead(detail, sessionFactoryAddress()));
  const pools = useLiquidityPools(
    detail.setupComplete
      ? { parentMarket: detail.parentMarket, childMarkets: detail.options.map((option) => option.market) }
      : undefined,
    { poll: true },
  );
  const parentPrices = useParentPrices(pools.data?.session);

  const poolsFailed = pools.isError;
  const status = sessionStatus(
    detail,
    now,
    !poolsFailed && pools.data ? sessionHasLiquidity(pools.data) : undefined,
    resolution.parent,
  );
  // past its resolution date a session trades only while a pool holds liquidity, which a failed read cannot tell
  const shown: SessionStatus =
    status === "trading" && poolsFailed && resolutionOpened(detail.closesAt, now) ? "unknown" : status;

  const pricesFailed = poolsFailed || parentPrices.isError;
  const prices: DecisionPrice[] | undefined = pricesFailed
    ? undefined
    : parentPrices.data?.flatMap((read, outcomeIndex) =>
        read ? [{ outcomeIndex, price: Number(formatEther(read.priceWad)), liquidity: read.liquidity }] : [],
      );

  return {
    status: shown,
    resolution,
    prices,
    pricesFailed,
  };
}

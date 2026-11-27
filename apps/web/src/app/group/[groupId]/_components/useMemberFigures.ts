"use client";

import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import type { SessionDetail } from "@/features/sessions/types";

import { sessionFactoryAddress } from "@/config/contracts";

import type { ParentResolution } from "@/types/sessionResolution";

import { memberFigures } from "./memberFigures";
import { resolutionRead } from "../../../market/[parentMarket]/_components/resolutionRead";
import { useMyTrades } from "../../../market/[parentMarket]/_components/useMyTrades";
import { useRealisedPortfolio } from "../../../market/[parentMarket]/_components/useRealisedPnl";

export function useMemberFigures(detail: SessionDetail, parent: ParentResolution | Error | undefined) {
  const stats = useSessionStats(detail.id);
  const trades = useMyTrades(detail);
  const portfolio = useRealisedPortfolio(resolutionRead(detail, sessionFactoryAddress()), parent);
  return memberFigures(detail, stats, trades, { parent, portfolio });
}

"use client";

import { useAccount } from "wagmi";

import { useSessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import type { SessionDetail } from "@/features/sessions/types";
import { useExecutor } from "@/features/trade-executor/api/getExecutor";

import { sessionFactoryAddress } from "@/config/contracts";

import type { ParentResolution } from "@/types/sessionResolution";

import { memberFigures } from "./memberFigures";
import { resolutionRead } from "../../../market/[parentMarket]/_components/resolutionRead";
import { useRealisedPortfolio } from "../../../market/[parentMarket]/_components/useRealisedPnl";

export function useMemberFigures(detail: SessionDetail, parent: ParentResolution | Error | undefined) {
  const { address } = useAccount();
  const executor = useExecutor();
  const deployed = executor.data ? executor.data.deployed : undefined;
  const stats = useSessionStats(detail.id);
  const ledger = useSessionLedger(detail.id, address ? (deployed ?? undefined) : undefined);
  const portfolio = useRealisedPortfolio(resolutionRead(detail, sessionFactoryAddress()), parent);
  return memberFigures(
    detail,
    stats,
    { connected: Boolean(address), wallet: { data: deployed, isError: executor.isError }, ledger },
    { parent, portfolio },
  );
}

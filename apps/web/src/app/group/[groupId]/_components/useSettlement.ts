"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchRealisedPnlInput } from "@/features/resolution/api/getRealisedPnl";
import type { SessionKey } from "@/features/resolution/api/useSessionResolution";
import { realisedPnl, type RealisedPnl } from "@/features/resolution/utils/realisedPnl";

import { STALE_TIME } from "@/lib/query";
import { publicClient } from "@/lib/web3/public-client";

import { DEFAULT_CHAIN_ID } from "@/config/chains";

import { realisedPnlKeyPrefix, WAITING_REREAD_MS } from "@/app/market/[parentMarket]/_components/useTradeWalletRedeem";
import type { ParentResolution } from "@/types/sessionResolution";

/** sDAI wei. */
export interface Settlement {
  pnl: RealisedPnl;
  /** What the tokens still held pay, the settled options only; redeemed payouts are in `pnl` alone. */
  held: bigint;
}

/** Under the realised P&L prefix, so every redeem and liquidity run that rereads the session page's P&L rereads it. */
export const settlementKey = (owner: Address | undefined, session: SessionKey | undefined) =>
  [
    ...realisedPnlKeyPrefix,
    "group",
    DEFAULT_CHAIN_ID,
    owner?.toLowerCase(),
    session?.sessionFactory.toLowerCase(),
    session && String(session.sessionId),
  ] as const;

export async function fetchSettlement(owner: Address, session: SessionKey): Promise<Settlement> {
  const input = await fetchRealisedPnlInput(publicClient, { chainId: DEFAULT_CHAIN_ID, owner, ...session });
  return { pnl: realisedPnl(input), held: realisedPnl({ ...input, splits: [], redeems: [] }).session.payout };
}

/** The visitor's settled figures in a member whose parent resolved; read only once it has. */
export function useSettlement(
  owner: Address | undefined,
  session: SessionKey | undefined,
  parent: ParentResolution | Error | undefined,
) {
  const resolved = parent !== undefined && !(parent instanceof Error) && parent.resolved;
  return useQuery({
    queryKey: settlementKey(owner, session),
    queryFn: owner && session && resolved ? () => fetchSettlement(owner, session) : skipToken,
    staleTime: STALE_TIME.balance,
    // a waiting option's figure arrives once its own market resolves
    refetchInterval: (query) => (query.state.data?.pnl.session.waiting.length ? WAITING_REREAD_MS : false),
  });
}

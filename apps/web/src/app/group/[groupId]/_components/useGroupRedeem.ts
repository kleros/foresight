"use client";

import { useState } from "react";

import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";

import {
  readGroupTradeWalletRedeem,
  type GroupRedeemRequest,
} from "@/features/resolution/api/getGroupTradeWalletRedeem";
import type { SessionKey } from "@/features/resolution/api/useSessionResolution";
import { REDEEM_ALLOW_LIST } from "@/features/resolution/oracle/allowlist";
import type { GroupRedeemMemberPlan } from "@/features/resolution/redeem/groupPlan";
import { fundsKeyPrefix } from "@/features/trade-executor/api/getFunds";

import { STALE_TIME } from "@/lib/query";
import { publicClient } from "@/lib/web3/public-client";

import { DEFAULT_CHAIN_ID } from "@/config/chains";

import {
  realisedPnlKeyPrefix,
  sendRedeemBatch,
  WAITING_REREAD_MS,
} from "@/app/market/[parentMarket]/_components/useTradeWalletRedeem";

import { sendGroupRedeem, type MemberSends } from "./groupRedeem";

export interface GroupRedeemMemberKey {
  id: string;
  /** Undefined until the member's session is read. */
  session: SessionKey | undefined;
  /** The member's session could not be read; the rest are planned without it. */
  unread: boolean;
}

/**
 * What the connected account's trade wallet can redeem across the group, read once every member's session is read or
 * has failed and one has resolved, and the press that sends it one member at a time.
 */
export function useGroupRedeem(members: readonly GroupRedeemMemberKey[], anyResolved: boolean) {
  const { address, chainId } = useAccount();
  const queryClient = useQueryClient();
  // read on and sent to DEFAULT_CHAIN_ID, as the session page's trade wallet redeem is
  const owner = chainId === DEFAULT_CHAIN_ID && REDEEM_ALLOW_LIST[DEFAULT_CHAIN_ID] ? address : undefined;
  const keyed = members.flatMap(({ id, session }) => (session ? [{ id, session }] : []));
  const request: GroupRedeemRequest | undefined =
    owner && members.every(({ session, unread }) => session || unread)
      ? { chainId: DEFAULT_CHAIN_ID, owner, members: keyed }
      : undefined;

  const query = useQuery({
    // under the funds prefix, so every run that rereads the trade wallet's balances rereads this too
    queryKey: [
      ...fundsKeyPrefix,
      DEFAULT_CHAIN_ID,
      owner?.toLowerCase(),
      "group-redeem",
      ...keyed.map(({ id, session }) => `${id}:${session.sessionFactory.toLowerCase()}:${session.sessionId}`),
    ],
    queryFn: request && anyResolved ? () => readGroupTradeWalletRedeem(publicClient, request) : skipToken,
    staleTime: STALE_TIME.balance,
    refetchInterval: (current) =>
      current.state.data?.plan.members.some((member) => member.waiting.length > 0) ? WAITING_REREAD_MS : false,
  });

  const [sends, setSends] = useState<MemberSends>();
  const [isRunning, setIsRunning] = useState(false);

  const redeem = async (shown: readonly GroupRedeemMemberPlan[]) => {
    if (!request || isRunning) return;
    const { owner: from } = request;
    setIsRunning(true);
    try {
      await sendGroupRedeem({
        shown,
        owner: from,
        chainId: DEFAULT_CHAIN_ID,
        read: () => readGroupTradeWalletRedeem(publicClient, request),
        send: (tx, onStage) => sendRedeemBatch(tx, from, { toasts: false, onStage }),
        onChange: setSends,
      });
    } finally {
      void queryClient.invalidateQueries({ queryKey: realisedPnlKeyPrefix });
      await queryClient.invalidateQueries({ queryKey: fundsKeyPrefix });
      setIsRunning(false);
    }
  };

  // an account on another chain still gets the Redeem control, as a prompt to switch
  const isWrongChain =
    address !== undefined && chainId !== DEFAULT_CHAIN_ID && Boolean(REDEEM_ALLOW_LIST[DEFAULT_CHAIN_ID]);

  return { ...query, owner, isWrongChain, sends, isRunning, redeem, forget: () => setSends(undefined) };
}

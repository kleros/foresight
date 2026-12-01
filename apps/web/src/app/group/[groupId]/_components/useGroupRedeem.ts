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
import { useIndexerLagUnread } from "@/features/sessions/api/indexerLagQuery";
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
  resolved: boolean;
}

/**
 * What the connected account's trade wallet can redeem across the group, read once every member's session is read or
 * has failed and one has resolved, and the press that sends it one member at a time.
 */
export function useGroupRedeem(members: readonly GroupRedeemMemberKey[], anyResolved: boolean) {
  const { address, chainId } = useAccount();
  const queryClient = useQueryClient();
  /** The indexer's lag could not be read; the page's `indexerBehind` reports that as behind too. */
  const indexerUnread = useIndexerLagUnread();
  const owner = chainId === DEFAULT_CHAIN_ID && REDEEM_ALLOW_LIST[DEFAULT_CHAIN_ID] ? address : undefined;
  const keyed = members.flatMap(({ id, session, resolved }) => (session ? [{ id, session, resolved }] : []));
  const request: GroupRedeemRequest | undefined =
    owner && members.every(({ session, unread }) => session || unread)
      ? { chainId: DEFAULT_CHAIN_ID, owner, members: keyed.map(({ id, session }) => ({ id, session })) }
      : undefined;

  const ownerKey = owner?.toLowerCase();
  const query = useQuery({
    queryKey: [
      ...fundsKeyPrefix,
      DEFAULT_CHAIN_ID,
      ownerKey,
      "group-redeem",
      ...keyed.map(
        ({ id, session, resolved }) =>
          `${id}:${session.sessionFactory.toLowerCase()}:${session.sessionId}:${resolved ? "resolved" : "open"}`,
      ),
    ],
    queryFn: request && anyResolved ? () => readGroupTradeWalletRedeem(publicClient, request) : skipToken,
    // the last plan stays on screen while a member's resolution change is read, never across accounts or groups
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[fundsKeyPrefix.length + 1] === ownerKey &&
      previous?.plan.members.every(({ sessionId }) => keyed.some(({ id }) => id === sessionId))
        ? previous
        : undefined,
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

  const isWrongChain =
    address !== undefined && chainId !== DEFAULT_CHAIN_ID && Boolean(REDEEM_ALLOW_LIST[DEFAULT_CHAIN_ID]);

  return { ...query, owner, isWrongChain, indexerUnread, sends, isRunning, redeem, forget: () => setSends(undefined) };
}

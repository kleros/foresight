"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { createViemTxGateway, type FlowRunStore } from "@foresight/tx-orchestrator";
import { getConnectorClient, sendTransaction } from "@wagmi/core";
import type { Address } from "viem";
import { getTransactionCount } from "viem/actions";

import { createLensExactInputQuoter, createLensQuoter } from "@/lib/swap/lens";
import { publicClient } from "@/lib/web3/public-client";
import { wagmiConfig } from "@/lib/web3/wagmi";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import type { CreditsRoute } from "@/config/contracts";

import type { GroupMember, GroupRequest } from "../flow/group";
import { createGroupPredictRun, type GroupPredictDriver, type GroupPredictProgress } from "../run/groupDriver";
import { predictGroupFlowId, predictRunStore } from "../run/interrupted";
import { tabOwnership } from "../run/ownership";
import { createPredictReader } from "../run/reader";

export interface GroupPredictRunInput {
  /** The indexer's id of the session group. */
  groupId: string;
  owner: Address;
  /** The collateral every member of the group shares. */
  collateral: Address;
  /** Null where credits cannot fund the collateral. */
  credits: CreditsRoute | null;
  /** Every member as read now, in group order; read when Predict is pressed and before each sub-run. */
  members: () => readonly GroupMember[];
  /** The popup's amount, funding and shares, read when Predict is pressed. */
  request: () => GroupRequest;
  /** Asked right before each wallet send of `sessionId`'s sub-run; false refuses it. */
  maySend?: (sessionId: string) => Promise<boolean>;
}

/** The grouped prediction run for one owner and group, kept across renders until either changes. */
export function useGroupPredictRun(input: GroupPredictRunInput | null): {
  driver: GroupPredictDriver | null;
  progress: GroupPredictProgress | null;
} {
  // a wallet leaving the chain mid-run nulls the input; the driver, and the record of what is on chain, stays
  const latest = useRef(input);
  if (input) latest.current = input;

  const storeRef = useRef<FlowRunStore | undefined>(undefined);
  const store = (storeRef.current ??= predictRunStore());

  const identity = latest.current && predictGroupFlowId(latest.current.groupId, latest.current.owner);

  const [driver, setDriver] = useState<GroupPredictDriver | null>(null);

  // built in an effect, since disposing a group driver is final and a remount disposes the previous one
  useEffect(() => {
    const held = latest.current;
    if (!identity || !held) {
      setDriver(null);
      return;
    }
    const { owner, collateral, credits } = held;
    const current = () => {
      const now = latest.current;
      if (!now) throw new Error("This group is no longer open for predictions.");
      return now;
    };

    const built = createGroupPredictRun({
      gateway: createViemTxGateway({
        client: publicClient,
        // wagmi refuses to send when the connected account or chain differs from these
        sendTransaction: (tx) =>
          sendTransaction(wagmiConfig, {
            account: owner,
            chainId: DEFAULT_CHAIN_ID,
            to: tx.to,
            data: tx.data,
            value: tx.value,
          }),
      }),
      reader: createPredictReader({
        client: publicClient,
        sessionId: held.groupId,
        collateral,
        credits,
        walletNonce: async (account, blockTag) =>
          getTransactionCount(await getConnectorClient(wagmiConfig, { account, chainId: DEFAULT_CHAIN_ID }), {
            address: account,
            blockTag,
          }),
      }),
      quoter: createLensQuoter(publicClient, DEFAULT_CHAIN_ID as 100),
      creditsQuoter: createLensExactInputQuoter(publicClient, DEFAULT_CHAIN_ID as 100),
      store,
      groupId: identity,
      ownership: tabOwnership(),
      members: () => current().members(),
      request: () => current().request(),
      maySend: (sessionId) => latest.current?.maySend?.(sessionId) ?? Promise.resolve(true),
    });
    setDriver(built);
    return () => built.dispose();
  }, [identity, store]);

  const progress = useSyncExternalStore(
    (onChange) => driver?.subscribe(onChange) ?? (() => {}),
    () => driver?.getProgress() ?? null,
    () => driver?.getProgress() ?? null,
  );

  return { driver, progress };
}

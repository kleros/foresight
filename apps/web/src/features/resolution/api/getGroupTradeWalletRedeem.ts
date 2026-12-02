import type { Address, PublicClient } from "viem";

import { executorAddress } from "@/lib/trade-executor/executor";

import { tradeExecutorFactoryAddress } from "@/config/contracts";

import { readRedeemInput } from "./getTradeWalletRedeem";
import type { SessionKey } from "./useSessionResolution";
import { planGroupTradeWalletRedeem, type GroupRedeemMember, type GroupRedeemPlan } from "../redeem/groupPlan";
import type { RedeemScope } from "../redeem/tradeWalletBatchAllowed";

export interface GroupRedeemRequest {
  chainId: number;
  /** The connected account; its trade wallet holds the balances. */
  owner: Address;
  /** In group order; `id` names the member in the plan. */
  members: readonly { id: string; session: SessionKey }[];
}

export interface GroupRedeemRead {
  /** Planned over the members read; a member whose read failed is left out and plans nothing. */
  plan: GroupRedeemPlan;
  /** Each read member's markets and tokens, read on-chain, by member id: what its batch may name (R4). */
  scopes: Readonly<Record<string, RedeemScope>>;
  /** Members whose session, resolution or balances could not be read (R1). */
  failed: string[];
  /** Why each failed member's read was rejected, by member id. */
  reasons?: Readonly<Record<string, unknown>>;
}

/** Each member's resolution, tokens and the trade wallet's balances, read on-chain, then planned as one group. */
export async function readGroupTradeWalletRedeem(
  client: PublicClient,
  { chainId, owner, members }: GroupRedeemRequest,
): Promise<GroupRedeemRead> {
  const factory = tradeExecutorFactoryAddress(chainId);
  if (!factory) throw new Error(`Redeem is not available on chain ${chainId}.`);
  const holder = executorAddress(factory, owner);
  const reads = await Promise.allSettled(
    members.map(({ session }) => readRedeemInput(client, { chainId, owner, ...session }, holder)),
  );

  const planned: GroupRedeemMember[] = [];
  const scopes: Record<string, RedeemScope> = {};
  const failed: string[] = [];
  const reasons: Record<string, unknown> = {};
  reads.forEach((read, position) => {
    const { id } = members[position]!;
    if (read.status === "rejected") {
      failed.push(id);
      reasons[id] = read.reason;
      return;
    }
    const { chainId: _chainId, owner: _owner, ...input } = read.value.input;
    planned.push({ sessionId: id, ...input });
    scopes[id] = read.value.scope;
  });

  return { plan: planGroupTradeWalletRedeem({ chainId, owner, members: planned }), scopes, failed, reasons };
}

import type { FlowTx } from "@foresight/tx-orchestrator";
import type { Address } from "viem";

import { batchExecuteTx, executorAddress, type ExecutorCall } from "@/lib/trade-executor/executor";

import { tradeExecutorFactoryAddress } from "@/config/contracts";

import {
  planRedeemCalls,
  sum,
  type RedeemBudget,
  type RedeemHolding,
  type RedeemPart,
  type TradeWalletRedeemInput,
} from "./plan";
import { REDEEM_ALLOW_LIST } from "../oracle/allowlist";

/** One session of a group, with its own markets, resolution and the trade wallet's balances. */
export interface GroupRedeemMember extends Omit<TradeWalletRedeemInput, "chainId" | "owner"> {
  sessionId: string;
}

export interface GroupTradeWalletRedeemInput {
  chainId: number;
  /** The connected account; the batch goes to its own trade wallet. */
  owner: Address;
  members: readonly GroupRedeemMember[];
}

export interface GroupRedeemMemberPlan {
  sessionId: string;
  /** The member's parent has not resolved: it plans no call and shows as waiting. */
  open: boolean;
  parts: RedeemPart[];
  /** Parent outcome indexes of this member whose child is waiting, as `RedeemPlan.waiting`. */
  waiting: number[];
  /** sDAI base units. */
  payout: bigint;
  /** This member's calls as one `batchExecute` on the trade wallet, sent on its own (A4); null when it redeems nothing. */
  tx: FlowTx | null;
}

export interface GroupRedeemPlan {
  /** One per member, in member order. */
  members: GroupRedeemMemberPlan[];
  payout: bigint;
  /** Every member's calls in one `batchExecute`; null when nothing is redeemable. */
  tx: FlowTx | null;
}

const holdingsOf = (each: GroupRedeemMember): RedeemHolding[] => [
  ...each.parentTokens,
  ...Object.values(each.childTokens).flatMap((holdings) => holdings ?? []),
];

/**
 * One wallet balance per token contract (R11): the lowest of the members' reads, less what earlier calls in the
 * batch redeem.
 */
function sharedBudget(members: readonly GroupRedeemMember[]): RedeemBudget {
  const left = new Map<string, bigint>();
  for (const { token, balance } of members.flatMap(holdingsOf)) {
    const key = token.toLowerCase();
    const seen = left.get(key);
    if (seen === undefined || balance < seen) left.set(key, balance);
  }
  return {
    available: ({ token }) => left.get(token.toLowerCase()) ?? 0n,
    spend: (token, amount) => {
      const key = token.toLowerCase();
      left.set(key, (left.get(key) ?? 0n) - amount);
    },
  };
}

/** What the trade wallet can redeem now across a group's members (oracle R10, R11), as one batch per member. */
export function planGroupTradeWalletRedeem({ chainId, owner, members }: GroupTradeWalletRedeemInput): GroupRedeemPlan {
  const factory = tradeExecutorFactoryAddress(chainId);
  const anyResolved = members.some(({ resolution }) => resolution.parent.resolved);
  if (anyResolved && (!REDEEM_ALLOW_LIST[chainId] || !factory)) {
    throw new Error(`Redeem is not available on chain ${chainId}.`);
  }

  const budget = sharedBudget(members);
  const batch = (calls: ExecutorCall[]) =>
    factory && calls.length > 0 ? batchExecuteTx(executorAddress(factory, owner), calls) : null;
  const calls: ExecutorCall[] = [];
  const plans = members.map(({ sessionId, ...each }): GroupRedeemMemberPlan => {
    const planned = planRedeemCalls({ ...each, chainId, owner }, budget);
    calls.push(...planned.calls);
    return {
      sessionId,
      open: !each.resolution.parent.resolved,
      parts: planned.parts,
      waiting: planned.waiting,
      payout: sum(planned.parts.map(({ payout }) => payout)),
      tx: batch(planned.calls),
    };
  });

  return { members: plans, payout: sum(plans.map(({ payout }) => payout)), tx: batch(calls) };
}

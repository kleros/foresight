import type { FlowTx } from "@foresight/tx-orchestrator";
import type { Address } from "viem";

import { batchExecuteTx, executorAddress, type ExecutorCall } from "@/lib/trade-executor/executor";

import { tradeExecutorFactoryAddress } from "@/config/contracts";

import { planRedeemCalls, type RedeemHolding, type RedeemPart, type TradeWalletRedeemInput } from "./plan";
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
}

export interface GroupRedeemPlan {
  /** One per member, in member order. */
  members: GroupRedeemMemberPlan[];
  payout: bigint;
  /** One `batchExecute` on the trade wallet; null when nothing is redeemable. */
  tx: FlowTx | null;
}

const sum = (values: bigint[]) => values.reduce((total, each) => total + each, 0n);

const holdingsOf = (each: GroupRedeemMember): RedeemHolding[] => [
  ...each.parentTokens,
  ...Object.values(each.childTokens).flatMap((holdings) => holdings ?? []),
];

/** What the trade wallet can redeem now across a group's members (oracle R10, R11), in one batch. */
export function planGroupTradeWalletRedeem({ chainId, owner, members }: GroupTradeWalletRedeemInput): GroupRedeemPlan {
  const factory = tradeExecutorFactoryAddress(chainId);
  if (members.some(({ resolution }) => resolution.parent.resolved) && (!REDEEM_ALLOW_LIST[chainId] || !factory)) {
    throw new Error(`Redeem is not available on chain ${chainId}.`);
  }

  // Members may read one token's balance at different times; plan from the lowest read (R11).
  const lowest = new Map<string, bigint>();
  for (const each of members) {
    for (const { token, balance } of holdingsOf(each)) {
      const key = token.toLowerCase();
      const seen = lowest.get(key);
      if (seen === undefined || balance < seen) lowest.set(key, balance);
    }
  }
  // A member redeems a token's full balance, so a token an earlier member redeemed has none left (R11).
  const spent = new Set<string>();
  const left = ({ token }: RedeemHolding): RedeemHolding => ({
    token,
    balance: spent.has(token.toLowerCase()) ? 0n : lowest.get(token.toLowerCase())!,
  });
  const calls: ExecutorCall[] = [];
  const plans = members.map(({ sessionId, ...each }): GroupRedeemMemberPlan => {
    const planned = planRedeemCalls({
      ...each,
      chainId,
      owner,
      parentTokens: each.parentTokens.map(left),
      childTokens: Object.fromEntries(
        Object.entries(each.childTokens).map(([option, holdings]) => [option, holdings?.map(left)]),
      ),
    });
    for (const token of planned.spent) spent.add(token.toLowerCase());
    calls.push(...planned.calls);
    return {
      sessionId,
      open: !each.resolution.parent.resolved,
      parts: planned.parts,
      waiting: planned.waiting,
      payout: sum(planned.parts.map(({ payout }) => payout)),
    };
  });

  return {
    members: plans,
    payout: sum(plans.map(({ payout }) => payout)),
    tx: calls.length > 0 && factory ? batchExecuteTx(executorAddress(factory, owner), calls) : null,
  };
}

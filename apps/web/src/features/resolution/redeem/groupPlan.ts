import type { FlowTx } from "@foresight/tx-orchestrator";
import type { Address } from "viem";

import type { RedeemPart, TradeWalletRedeemInput } from "./plan";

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

/** What the trade wallet can redeem now across a group's members (oracle R10, R11), in one batch. */
export const planGroupTradeWalletRedeem: (input: GroupTradeWalletRedeemInput) => GroupRedeemPlan = () => {
  throw new Error("not implemented");
};

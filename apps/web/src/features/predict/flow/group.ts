import type { FlowTx, TxStep } from "@foresight/tx-orchestrator";
import type { Address } from "viem";

import type { PredictDeps } from "./plan";
import type {
  PlannedRequest,
  PredictCtx,
  PredictOption,
  PredictRequest,
  PredictSlippage,
  PredictSnapshot,
} from "./types";

/** A grouped run's shares cannot be used as given: no moved event, a share on an untouched session, or a sum off T. */
export class GroupSharesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GroupSharesError";
  }
}

/** One session of a group, with its own parent market, read on-chain. */
export interface GroupMember {
  sessionId: string;
  ctx: PredictCtx;
  /** The options the visitor moved in this session; empty when none. */
  options: readonly PredictOption[];
  /** Every option of the session, as the chain has its market and tokens. */
  sessionOptions: readonly Omit<PredictOption, "targetPriceWad">[];
}

/** What the whole group run spends, as the popup showed it; T is `collateralIn + creditsToSpend`. */
export type GroupFunding = Pick<
  PredictRequest,
  "deposit" | "depositNative" | "collateralIn" | "collateralBefore" | "creditsFromEoa" | "creditsToSpend"
>;

export interface GroupRequest extends GroupFunding {
  /** One per member, in member order, frozen when the quote is shown. */
  shares: readonly bigint[];
  slippage: PredictSlippage;
  startedAt: number;
}

/** One session's part of a grouped run. */
export interface SubRun {
  sessionId: string;
  ctx: PredictCtx;
  /** The options this sub-run moves, all of its own session. */
  options: readonly PredictOption[];
  /** The tokens this sub-run's approvals may name: its own session's collateral and option tokens. */
  sessionTokens: readonly Address[];
  share: bigint;
  /** This sub-run's funding slice. */
  request: PredictRequest;
}

/** T over the sessions by how many events each moved: `T / k` each for the k moved, the remainder to one, 0 to the rest. */
export const splitShares: (total: bigint, moved: readonly number[]) => bigint[] = () => {
  throw new Error("not implemented");
};

/** Every share but the last as edited, the last derived so they sum to T; a positive share on an untouched session is refused. */
export const adjustShares: (total: bigint, moved: readonly number[], edits: readonly bigint[]) => bigint[] = () => {
  throw new Error("not implemented");
};

/** One sub-run per member, each with its own context, tokens and funding slice. */
export const planGroup: (members: readonly GroupMember[], request: GroupRequest) => SubRun[] = () => {
  throw new Error("not implemented");
};

/** A sub-run's steps, with ids no other sub-run of the group shares. */
export const subRunSteps: (
  sub: SubRun,
  request: PlannedRequest,
  deps: PredictDeps,
) => TxStep<PredictSnapshot, PredictCtx>[] = () => {
  throw new Error("not implemented");
};

/** Throws `UnlistedTxError` where `tx` departs from the sub-run's own allow-list, as `assertListed` does for one session. */
export const assertSubRunListed: (args: { sub: SubRun; tx: FlowTx; from?: Address }) => void = () => {
  throw new Error("not implemented");
};

"use client";

import type { FlowRunStore, TxGateway } from "@foresight/tx-orchestrator";

import type { ExactInputQuoter, SwapQuoter } from "@/lib/swap/types";

import type { PredictProgress, PredictStage } from "./types";
import type { GroupMember, GroupRequest } from "../flow/group";
import type { HeldTo, MovedPlans, PredictReader } from "../flow/types";

/** What became of one session's sub-run. `idle`: it ended with its share unspent, for `idle`'s reason. */
export type SubRunState = "pending" | "running" | "settled" | "idle" | "moved" | "halted";

export interface SubRunProgress {
  sessionId: string;
  share: bigint;
  state: SubRunState;
  /** Why a sub-run left its share in the trade wallet. */
  idle?: "no-route" | "at-estimates";
  /** At `moved`: what changed in this session since the run was held to it. */
  moved?: MovedPlans;
  batches: number;
  batchesDone: number;
}

export interface GroupPredictProgress {
  stage: PredictStage;
  /** One per member with a share, in the order they run. */
  subRuns: SubRunProgress[];
  failure?: PredictProgress["failure"];
}

/** What each session's sub-run is held to, by session id. */
export type GroupHeldTo = Readonly<Record<string, HeldTo>>;

export interface GroupPredictDriver {
  start(held?: GroupHeldTo): void;
  /** Goes on from `moved` in the session that stopped there. */
  confirm(): void;
  /** Loads a stored group run for review, reconciled with the chain. Signs nothing. */
  recover(): void;
  /** Continues a stored group run at its first sub-run not settled. */
  resume(held?: GroupHeldTo): void;
  dispose(): void;
  getProgress(): GroupPredictProgress;
  subscribe(listener: () => void): () => void;
}

/** Drives one grouped prediction: one deposit, then one sub-run per session in sequence. */
export const createGroupPredictRun: (args: {
  gateway: TxGateway;
  reader: PredictReader;
  quoter: SwapQuoter;
  creditsQuoter?: ExactInputQuoter;
  /** Keyed per chain, owner and group, so no two group runs share a stored record. */
  groupId: string;
  store?: FlowRunStore;
  members: () => readonly GroupMember[];
  request: () => GroupRequest;
}) => GroupPredictDriver = () => {
  throw new Error("not implemented");
};

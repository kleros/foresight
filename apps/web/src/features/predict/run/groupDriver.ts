"use client";

import type { FlowRunStore, TxGateway } from "@foresight/tx-orchestrator";

import type { ExactInputQuoter, SwapQuoter } from "@/lib/swap/types";

import { createPredictRun } from "./driver";
import type { PredictDriver, PredictProgress, PredictStage } from "./types";
import {
  assertSubRunListed,
  GroupSharesError,
  sliceGroup,
  subRunStepIds,
  type GroupMember,
  type GroupRequest,
  type SubRun,
} from "../flow/group";
import type { HeldTo, MovedPlans, PredictOption, PredictReader } from "../flow/types";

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

/** How a sub-run ended, as the group's stored record keeps it. */
type SubRunEnd = { state: "settled"; batches: number } | { state: "idle"; idle: NonNullable<SubRunProgress["idle"]> };

/** The group's stored record: the shares and estimates frozen at start, how each sub-run ended, and which ended before signing. */
interface GroupRecord {
  request: GroupRequest;
  /** The sessions in the order the shares follow, each with the options it moved. */
  sessions: { sessionId: string; options: PredictOption[] }[];
  ended: Record<string, SubRunEnd>;
  /** Sessions that ended before signing anything, whose deposit and credits transfer pass to the next. */
  skipped: string[];
}

const GROUP_ADAPTER_ID = "predict-group";

const idleReason = (progress: PredictProgress): SubRunProgress["idle"] => {
  const reason = progress.failure?.reason;
  // a sub-run that split nothing has spent nothing of its share
  if (progress.stage !== "halted" || progress.batchesDone > 0) return undefined;
  return reason === "no-route" || reason === "at-estimates" ? reason : undefined;
};

/** Drives one grouped prediction: one deposit, then one sub-run per session in sequence. */
export function createGroupPredictRun(args: {
  gateway: TxGateway;
  reader: PredictReader;
  quoter: SwapQuoter;
  creditsQuoter?: ExactInputQuoter;
  /** Keyed per chain, owner and group, so no two group runs share a stored record. */
  groupId: string;
  store?: FlowRunStore;
  members: () => readonly GroupMember[];
  request: () => GroupRequest;
}): GroupPredictDriver {
  const listeners = new Set<() => void>();
  let record: GroupRecord | undefined;
  let subs: SubRun[] = [];
  let current: { sub: SubRun; driver: PredictDriver; ending?: true } | undefined;
  let held: GroupHeldTo | undefined;
  /** A stored group run waiting for `resume`, with no sub-run of its own stored to review. */
  let reviewing = false;
  let done = false;
  let disposed = false;
  let failure: GroupPredictProgress["failure"];
  let cached: GroupPredictProgress;

  const subFlowId = (sub: SubRun) => `${args.groupId}/${sub.sessionId}`;

  function stage(): PredictStage {
    if (failure) return "halted";
    if (current) {
      const sub = current.driver.getProgress().stage;
      return sub === "complete" ? "quoting" : sub;
    }
    if (reviewing) return "review";
    return done ? "complete" : "idle";
  }

  function subRunProgress(sub: SubRun): SubRunProgress {
    const base = { sessionId: sub.sessionId, share: sub.share };
    const end = record?.ended[sub.sessionId];
    if (end?.state === "settled") return { ...base, state: "settled", batches: end.batches, batchesDone: end.batches };
    if (end?.state === "idle") return { ...base, state: "idle", idle: end.idle, batches: 0, batchesDone: 0 };
    if (current?.sub.sessionId !== sub.sessionId) return { ...base, state: "pending", batches: 0, batchesDone: 0 };
    const progress = current.driver.getProgress();
    const counts = { batches: progress.batches, batchesDone: progress.batchesDone };
    if (progress.stage === "moved") return { ...base, state: "moved", moved: progress.moved, ...counts };
    return { ...base, state: progress.failure ? "halted" : "running", ...counts };
  }

  function notify() {
    cached = {
      stage: stage(),
      subRuns: subs.map(subRunProgress),
      ...((failure ?? current?.driver.getProgress().failure)
        ? { failure: failure ?? current?.driver.getProgress().failure }
        : {}),
    };
    for (const listener of listeners) listener();
  }

  /** Writes the group's record; a refused write clears it, so no later visit re-runs a sub-run already spent. */
  function save(): boolean {
    if (!args.store || !record) return true;
    try {
      args.store.save({
        flowId: args.groupId,
        adapterId: GROUP_ADAPTER_ID,
        snapshot: record,
        ctx: {},
        steps: [],
        status: "running",
      });
      return true;
    } catch {
      try {
        args.store.clear(args.groupId);
      } catch {
        // nothing more can be done from here; the run stops
      }
      failure = { reason: "storage", retryable: false };
      return false;
    }
  }

  function finish() {
    done = true;
    current = undefined;
    args.store?.clear(args.groupId);
    notify();
  }

  /** Ends the current sub-run as `outcome`, then goes on to the next one in a later task, past the sub-run's own events. */
  function end(sub: SubRun, outcome: SubRunEnd, skipped: boolean) {
    if (!record || current?.sub.sessionId !== sub.sessionId || current.ending) return;
    current.ending = true;
    record.ended[sub.sessionId] = outcome;
    if (skipped) record.skipped.push(sub.sessionId);
    if (!save()) {
      notify();
      return;
    }
    const ending = current.driver;
    queueMicrotask(() => {
      if (outcome.state === "idle") ending.reset();
      ending.dispose();
      if (disposed || current?.driver !== ending) return;
      current = undefined;
      advance();
    });
  }

  /** Plans the sub-runs from the frozen request and estimates, on each session as read now; false, halted, when it cannot. */
  function replan(): boolean {
    if (!record) return false;
    const live = args.members();
    const members = record.sessions.flatMap(({ sessionId, options }) => {
      const member = live.find((each) => each.sessionId === sessionId);
      return member ? [{ ...member, options }] : [];
    });
    try {
      if (live.length !== record.sessions.length || members.length !== live.length) {
        throw new GroupSharesError("The group's sessions changed since the shares were frozen.");
      }
      subs = sliceGroup(members, record.request, record.skipped);
      return true;
    } catch {
      failure = { reason: "unknown", retryable: false };
      return false;
    }
  }

  function open(sub: SubRun): PredictDriver {
    const ids = subRunStepIds(sub);
    const driver = createPredictRun({
      gateway: args.gateway,
      reader: args.reader,
      quoter: args.quoter,
      creditsQuoter: args.creditsQuoter,
      flowId: subFlowId(sub),
      ctx: () => sub.ctx,
      snapshot: () => sub.request,
      store: args.store,
      sessionOptions: () => sub.sessionOptions,
      stepIds: ids,
      assertListed: (tx, from) => assertSubRunListed({ sub, tx, from }),
      // with the orchestrator's clearing of the sub-run's record, in one task
      onComplete: () => end(sub, { state: "settled", batches: driver.getProgress().batches }, false),
    });
    current = { sub, driver };
    driver.subscribe(() => {
      if (current?.driver !== driver) return;
      const progress = driver.getProgress();
      const idle = idleReason(progress);
      // read from the steps, which a recovered run restores settled, not from what this tab sent
      const funded = progress.steps.some(
        (row) => (row.id === ids.deposit || row.id === ids.addCredits) && row.state === "success",
      );
      if (idle) end(sub, { state: "idle", idle }, !funded);
      notify();
    });
    return driver;
  }

  /** Starts the first sub-run that has not ended, or finishes the run. */
  function advance() {
    if (!replan()) {
      notify();
      return;
    }
    const sub = subs.find((each) => !record?.ended[each.sessionId]);
    if (!sub) {
      finish();
      return;
    }
    open(sub).start(held?.[sub.sessionId]);
    notify();
  }

  function recoverGroup(): boolean {
    const stored = args.store?.load<GroupRecord, unknown>(args.groupId);
    if (!stored || stored.adapterId !== GROUP_ADAPTER_ID) return false;
    record = stored.snapshot;
    if (!replan()) {
      notify();
      return true;
    }
    const sub = subs.find((each) => !record?.ended[each.sessionId]);
    if (!sub) {
      finish();
      return true;
    }
    if (args.store?.load(subFlowId(sub))) open(sub).recover();
    else reviewing = true;
    notify();
    return true;
  }

  const busy = () => Boolean(failure || (!done && (current || reviewing || record)));

  cached = { stage: "idle", subRuns: [] };

  return {
    start(heldTo) {
      if (busy() || disposed) return;
      if (recoverGroup()) return;
      held = heldTo;
      done = false;
      const sessions = args.members().map(({ sessionId, options }) => ({ sessionId, options: [...options] }));
      record = { request: args.request(), sessions, ended: {}, skipped: [] };
      // saved before any sub-run can sign, so a resume finds the shares frozen here
      if (!replan() || !save()) {
        record = undefined;
        notify();
        return;
      }
      advance();
    },

    confirm() {
      current?.driver.confirm();
    },

    recover() {
      if (busy() || disposed) return;
      recoverGroup();
    },

    resume(heldTo) {
      held = heldTo;
      if (current) {
        current.driver.resume(heldTo?.[current.sub.sessionId]);
        return;
      }
      if (!reviewing) return;
      reviewing = false;
      advance();
    },

    dispose() {
      disposed = true;
      current?.driver.dispose();
    },

    getProgress: () => cached,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

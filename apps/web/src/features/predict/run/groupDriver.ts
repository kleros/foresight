"use client";

import { classifyTxError, type FlowRunStore, type TxGateway } from "@foresight/tx-orchestrator";
import type { Address } from "viem";

import type { ExactInputQuoter, SwapQuoter } from "@/lib/swap/types";

import { createPredictRun } from "./driver";
import type { RunOwnership } from "./ownership";
import type { PredictDriver, PredictFailureReason, PredictProgress, PredictStage } from "./types";
import {
  assertSubRunListed,
  sliceGroup,
  subRunStepIds,
  tradeWalletDraw,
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

/** `sessions-changed`: a session's parent, collateral or options, as read now, are not the ones its share was frozen on. */
export type GroupFailureReason = PredictFailureReason | "sessions-changed";

export interface GroupPredictProgress {
  stage: PredictStage;
  /** One per member with a share, in the order they run. */
  subRuns: SubRunProgress[];
  failure?: { reason: GroupFailureReason; retryable: boolean };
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
  /** Goes on from a retryable stop, the group's own or its current sub-run's. */
  retry(held?: GroupHeldTo): void;
  dispose(): void;
  getProgress(): GroupPredictProgress;
  subscribe(listener: () => void): () => void;
}

/** How a sub-run ended, as the group's stored record keeps it. */
type SubRunEnd = { state: "settled"; batches: number } | { state: "idle"; idle: NonNullable<SubRunProgress["idle"]> };

type OptionTokens = Omit<PredictOption, "targetPriceWad">;

/** A session as the group froze it at start: the options it moved, and its markets and tokens as read then. */
interface FrozenSession {
  sessionId: string;
  options: PredictOption[];
  parentMarket: Address;
  collateral: Address;
  sessionOptions: OptionTokens[];
}

/** The group's stored record: the shares and sessions frozen at start, how each sub-run ended, and which ended before signing. */
interface GroupRecord {
  request: GroupRequest;
  /** In the order the shares follow. */
  sessions: FrozenSession[];
  ended: Record<string, SubRunEnd>;
  /** Sessions that ended before signing anything, whose deposit and credits transfer pass to the next. */
  skipped: string[];
}

const GROUP_ADAPTER_ID = "predict-group";

const TOKEN_KEYS = ["childMarket", "underlying", "upToken", "downToken", "invalidToken"] as const;

const sameAddress = (a: unknown, b: Address) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

const freeze = ({ sessionId, options, ctx, sessionOptions }: GroupMember): FrozenSession => ({
  sessionId,
  options: [...options],
  parentMarket: ctx.parentMarket,
  collateral: ctx.collateral,
  sessionOptions: sessionOptions.map((each) => ({
    childMarket: each.childMarket,
    underlying: each.underlying,
    upToken: each.upToken,
    downToken: each.downToken,
    invalidToken: each.invalidToken,
  })),
});

/** True when `member`, as read now, has the parent, collateral and options `frozen` was planned on. */
function sameSession(frozen: FrozenSession, member: GroupMember): boolean {
  if (!sameAddress(frozen.parentMarket, member.ctx.parentMarket)) return false;
  if (!sameAddress(frozen.collateral, member.ctx.collateral)) return false;
  if (!Array.isArray(frozen.sessionOptions) || frozen.sessionOptions.length !== member.sessionOptions.length) {
    return false;
  }
  return frozen.sessionOptions.every((option) => {
    const live = member.sessionOptions.find((each) => sameAddress(option.childMarket, each.childMarket));
    return live !== undefined && TOKEN_KEYS.every((key) => sameAddress(option[key], live[key]));
  });
}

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
  /** Which tab drives the group and each of its sub-runs; without it this driver takes them as its own. */
  ownership?: RunOwnership;
  /** Asked right before each send of `sessionId`'s sub-run; false refuses it. */
  maySend?: (sessionId: string) => Promise<boolean>;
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
  /** Set while the trade wallet is read before the group's first send. */
  let pinning = false;
  let failure: GroupPredictProgress["failure"];
  let retryFailed: (() => void) | undefined;
  let owned = !args.ownership;
  let claiming = false;
  let release: (() => void) | undefined;
  let cached: GroupPredictProgress;

  const subFlowId = (sub: SubRun) => `${args.groupId}/${sub.sessionId}`;

  function stage(): PredictStage {
    if (failure) return "halted";
    if (pinning) return "quoting";
    if (current) {
      const sub = current.driver.getProgress().stage;
      // a sub-run claiming its tab lock reads idle, as does one reset at its end
      return sub === "complete" || sub === "idle" ? "quoting" : sub;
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
    const shown = failure ?? current?.driver.getProgress().failure;
    cached = { stage: stage(), subRuns: subs.map(subRunProgress), ...(shown ? { failure: shown } : {}) };
    for (const listener of listeners) listener();
  }

  function fail(reason: GroupFailureReason, retry?: () => void) {
    failure = { reason, retryable: Boolean(retry) };
    retryFailed = retry;
    notify();
  }

  /** Runs `then` once this tab holds the group, or reports it held by another tab. */
  function claimed(then: () => void) {
    if (owned) {
      then();
      return;
    }
    claiming = true;
    void args
      .ownership!.claim(args.groupId)
      .catch(() => null)
      .then((letGo) => {
        claiming = false;
        if (disposed) {
          letGo?.();
          return;
        }
        if (!letGo) {
          fail("elsewhere", () => claimed(then));
          return;
        }
        release = letGo;
        owned = true;
        then();
      });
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

  /** Plans the sub-runs from the frozen record on each session as read now; why it cannot, when it cannot. */
  function replan(): "sessions-changed" | "unknown" | undefined {
    if (!record) return "unknown";
    const live = args.members();
    const members = record.sessions.flatMap((frozen) => {
      const member = live.find((each) => each.sessionId === frozen.sessionId);
      return member && sameSession(frozen, member) ? [{ ...member, options: frozen.options }] : [];
    });
    if (members.length !== record.sessions.length) return "sessions-changed";
    try {
      subs = sliceGroup(members, record.request, record.skipped);
      return undefined;
    } catch {
      return "unknown";
    }
  }

  function open(sub: SubRun): PredictDriver {
    const ids = subRunStepIds(sub);
    const maySend = args.maySend;
    const driver = createPredictRun({
      gateway: args.gateway,
      reader: args.reader,
      quoter: args.quoter,
      creditsQuoter: args.creditsQuoter,
      flowId: subFlowId(sub),
      ctx: () => sub.ctx,
      snapshot: () => sub.request,
      store: args.store,
      ownership: args.ownership,
      maySend: maySend && (() => maySend(sub.sessionId)),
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

  /**
   * Opens `sub`, which carries the deposit, once the trade wallet holds what the popup counted on it for every sub-run
   * left; with less, nothing of the group has been signed, so the group record is dropped as a single run's start is.
   */
  function pinThenOpen(sub: SubRun) {
    pinning = true;
    notify();
    const draw = tradeWalletDraw(subs.slice(subs.indexOf(sub)));
    void Promise.all([
      args.reader.collateralBalance(sub.ctx.executor),
      args.reader.creditsBalance(sub.ctx.executor),
    ]).then(
      ([collateral, credits]) => {
        pinning = false;
        if (disposed || !record) return;
        if (collateral < draw.collateral || credits < draw.credits) {
          args.store?.clear(args.groupId);
          record = undefined;
          fail("balance");
          return;
        }
        open(sub).start(held?.[sub.sessionId]);
        notify();
      },
      (error: unknown) => {
        pinning = false;
        if (disposed) return;
        fail(classifyTxError(error), advance);
      },
    );
  }

  /** Starts the first sub-run that has not ended, or finishes the run. */
  function advance() {
    const why = replan();
    if (why) {
      fail(why, why === "sessions-changed" ? advance : undefined);
      return;
    }
    const index = subs.findIndex((each) => !record?.ended[each.sessionId]);
    const sub = subs[index];
    if (!sub) {
      finish();
      return;
    }
    const first = subs.slice(0, index).every((each) => record?.skipped.includes(each.sessionId));
    if (first && !args.store?.load(subFlowId(sub))) {
      pinThenOpen(sub);
      return;
    }
    open(sub).start(held?.[sub.sessionId]);
    notify();
  }

  function recoverGroup(): boolean {
    const stored = args.store?.load<GroupRecord, unknown>(args.groupId);
    if (!stored || stored.adapterId !== GROUP_ADAPTER_ID) return false;
    record = stored.snapshot;
    const why = replan();
    if (why) {
      fail(why, why === "sessions-changed" ? recoverGroup : undefined);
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

  const busy = () => Boolean(claiming || pinning || current || reviewing || (record && !done));

  cached = { stage: "idle", subRuns: [] };

  return {
    start(heldTo) {
      if (busy() || disposed) return;
      claimed(() => {
        if (busy() || disposed) return;
        failure = undefined;
        retryFailed = undefined;
        if (recoverGroup()) return;
        held = heldTo;
        done = false;
        record = { request: args.request(), sessions: args.members().map(freeze), ended: {}, skipped: [] };
        const why = replan();
        // saved before any sub-run can sign, so a resume finds the shares frozen here
        if (why || !save()) {
          record = undefined;
          if (why) fail(why);
          else notify();
          return;
        }
        advance();
      });
    },

    confirm() {
      current?.driver.confirm();
    },

    recover() {
      if (busy() || disposed) return;
      claimed(() => {
        if (busy() || disposed) return;
        failure = undefined;
        retryFailed = undefined;
        recoverGroup();
      });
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

    retry(heldTo) {
      if (disposed) return;
      if (heldTo) held = heldTo;
      if (failure) {
        const again = retryFailed;
        if (!again) return;
        failure = undefined;
        retryFailed = undefined;
        again();
        return;
      }
      // a sub-run's retry clears even a stop it cannot retry
      if (current?.driver.getProgress().failure?.retryable) current.driver.retry(heldTo?.[current.sub.sessionId]);
    },

    dispose() {
      disposed = true;
      current?.driver.dispose();
      const letGo = release;
      release = undefined;
      owned = !args.ownership;
      letGo?.();
    },

    getProgress: () => cached,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

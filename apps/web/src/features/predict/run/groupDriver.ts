"use client";

import type { FlowRunStore, TxGateway } from "@foresight/tx-orchestrator";

import type { ExactInputQuoter, SwapQuoter } from "@/lib/swap/types";

import { createPredictRun } from "./driver";
import { awaitsReceipt } from "./interrupted";
import type { RunOwnership } from "./ownership";
import type { PredictDriver, PredictFailureReason, PredictProgress, PredictStage } from "./types";
import {
  assertSubRunListed,
  planGroup,
  sameMember,
  subRunStepIds,
  walletDraw,
  type GroupMember,
  type GroupRequest,
  type SubRun,
} from "../flow/group";
import type { HeldTo, MovedPlans, PredictCtx, PredictReader, PredictSnapshot } from "../flow/types";

/** What became of one session's sub-run. `idle`: it ended with its share unspent, for `idle`'s reason. */
export type SubRunState = "pending" | "running" | "settled" | "partial" | "idle" | "moved" | "halted";

type SubRunStopReason = "no-route" | "at-estimates";

export interface SubRunProgress {
  sessionId: string;
  share: bigint;
  state: SubRunState;
  /** Why a sub-run left its share in the trade wallet. */
  idle?: SubRunStopReason;
  /** Why later batches stopped after some batches settled; the share has already been split. */
  stopped?: SubRunStopReason;
  /** At `moved`: what changed in this session since the run was held to it. */
  moved?: MovedPlans;
  batches: number;
  batchesDone: number;
}

/** `sessions-changed`: a session still to run reads, now, with other contracts or options than the run froze. */
export type GroupFailureReason = PredictFailureReason | "sessions-changed";

export interface GroupPredictProgress {
  stage: PredictStage;
  /** One per member with a share, in the order they run. */
  subRuns: SubRunProgress[];
  failure?: { reason: GroupFailureReason; retryable: boolean };
  /** The request of a group run restored from storage. It, not the popup's form, is what the run signs. */
  recovered?: GroupRequest;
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
  /** Goes on from a stop: the group's own, its sub-run's when that can be retried, or a sub-run that stored nothing. */
  retry(held?: GroupHeldTo): void;
  /**
   * Throws the group run away, its sub-runs' stored records included, so the next start plans from the form. Refused
   * while a sub-run reads the chain or the wallet is open, and while any sub-run holds a send whose outcome is unread.
   */
  reset(): void;
  dispose(): void;
  getProgress(): GroupPredictProgress;
  subscribe(listener: () => void): () => void;
}

/** How a sub-run ended, as the group's stored record keeps it. */
type SubRunEnd =
  | { state: "settled"; batches: number }
  | { state: "idle"; idle: SubRunStopReason }
  | { state: "partial"; stopped: SubRunStopReason; batches: number; batchesDone: number };

/** The group's stored record: the members and shares frozen at start, and how each sub-run ended. */
interface GroupRecord {
  /** Names this run's sub-run records, so a later run of the same group never restores one of them. */
  runId: string;
  request: GroupRequest;
  /** As read when the run started, in the order the shares follow; every sub-run signs against these. */
  members: GroupMember[];
  ended: Record<string, SubRunEnd>;
  /** Sessions that ended before signing anything, whose deposit and credits transfer pass to the next. */
  skipped: string[];
}

const GROUP_ADAPTER_ID = "predict-group";

type Phase = "idle" | "claiming" | "review" | "pinning" | "running" | "stopped" | "complete";

const freeze = ({ sessionId, ctx, options, sessionOptions }: GroupMember): GroupMember => ({
  sessionId,
  ctx: { ...ctx, credits: ctx.credits ? { ...ctx.credits } : null },
  options: options.map((option) => ({ ...option })),
  sessionOptions: sessionOptions.map(({ childMarket, underlying, upToken, downToken, invalidToken }) => ({
    childMarket,
    underlying,
    upToken,
    downToken,
    invalidToken,
  })),
});

function isRecord(value: unknown): value is GroupRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<GroupRecord>;
  return (
    typeof record.runId === "string" &&
    Array.isArray(record.members) &&
    Array.isArray(record.request?.shares) &&
    typeof record.ended === "object" &&
    record.ended !== null &&
    Array.isArray(record.skipped)
  );
}

function stopReason(progress: PredictProgress): SubRunStopReason | undefined {
  if (progress.stage !== "halted" || progress.pendingHash || progress.unanswered) return undefined;
  const reason = progress.failure?.reason;
  return reason === "no-route" || reason === "at-estimates" ? reason : undefined;
}

let runSerial = 0;
const newRunId = () => `${Date.now().toString(36)}-${(runSerial += 1).toString(36)}`;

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
  let phase: Phase = "idle";
  let record: GroupRecord | undefined;
  let subs: SubRun[] = [];
  let current: { sub: SubRun; driver: PredictDriver; ending?: true } | undefined;
  let held: GroupHeldTo | undefined;
  let recovered = false;
  let failure: GroupPredictProgress["failure"];
  let retryFailed: (() => void) | undefined;
  let owned = !args.ownership;
  let release: (() => void) | undefined;
  let disposed = false;
  let cached: GroupPredictProgress = { stage: "idle", subRuns: [] };

  const subFlowId = (runId: string, sessionId: string) => `${args.groupId}/${runId}/${sessionId}`;
  const flowOf = (sub: Pick<SubRun, "sessionId">) => subFlowId(record!.runId, sub.sessionId);

  function stage(): PredictStage {
    if (failure) return "halted";
    switch (phase) {
      case "claiming":
      case "pinning":
        return "quoting";
      case "running": {
        const sub = current?.driver.getProgress().stage ?? "quoting";
        // a sub-run claiming its tab reads idle, as does one between its end and the next sub-run
        return sub === "idle" || sub === "complete" ? "quoting" : sub;
      }
      case "stopped":
        return "halted";
      default:
        return phase;
    }
  }

  function subRunProgress(sub: SubRun): SubRunProgress {
    const base = { sessionId: sub.sessionId, share: sub.share };
    const end = record?.ended[sub.sessionId];
    if (end?.state === "settled") return { ...base, state: "settled", batches: end.batches, batchesDone: end.batches };
    if (end?.state === "idle") return { ...base, state: "idle", idle: end.idle, batches: 0, batchesDone: 0 };
    if (end?.state === "partial") return { ...base, ...end };
    if (current?.sub.sessionId !== sub.sessionId) return { ...base, state: "pending", batches: 0, batchesDone: 0 };
    const progress = current.driver.getProgress();
    const counts = { batches: progress.batches, batchesDone: progress.batchesDone };
    if (progress.stage === "moved") return { ...base, state: "moved", moved: progress.moved, ...counts };
    return { ...base, state: progress.failure ? "halted" : "running", ...counts };
  }

  function notify() {
    const shown = failure ?? (phase === "running" ? current?.driver.getProgress().failure : undefined);
    cached = {
      stage: stage(),
      subRuns: subs.map(subRunProgress),
      ...(shown ? { failure: shown } : {}),
      ...(recovered && record ? { recovered: record.request } : {}),
    };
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
    const before = phase;
    phase = "claiming";
    notify();
    void args
      .ownership!.claim(args.groupId)
      .catch(() => null)
      .then((letGo) => {
        if (disposed) {
          letGo?.();
          return;
        }
        phase = before;
        if (!letGo) {
          fail("elsewhere", () => claimed(then));
          return;
        }
        release = letGo;
        owned = true;
        then();
      });
  }

  const storedRun = (flowId: string) => args.store?.load<PredictSnapshot, PredictCtx>(flowId) ?? null;

  /** A stale record cannot restart spent shares, but an unresolved send still needs its group's recovery data. */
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
        retainWhileUnsettled: record.members.map(({ sessionId }) => subFlowId(record!.runId, sessionId)),
      });
      return true;
    } catch {
      try {
        if (!hasPendingSubRun()) args.store.clear(args.groupId);
      } catch {
        // the record stays as last written, which a later visit reviews before anything is signed
      }
      return false;
    }
  }

  /** Clears each stored sub-run record of `runId` but those still waiting on a send. */
  function clearSubRuns(runId: string, members: readonly Pick<GroupMember, "sessionId">[]) {
    for (const { sessionId } of members) {
      const flowId = subFlowId(runId, sessionId);
      const stored = storedRun(flowId);
      if (stored && !awaitsReceipt(stored)) args.store?.clear(flowId);
    }
  }

  /** Clears sub-run records an earlier run of this group left, but those still waiting on a send. */
  function clearEarlierRuns() {
    const prefix = `${args.groupId}/`;
    for (const stored of args.store?.list<PredictSnapshot, PredictCtx>() ?? []) {
      if (stored.flowId.startsWith(prefix) && !awaitsReceipt(stored)) args.store?.clear(stored.flowId);
    }
  }

  function hasPendingSubRun(): boolean {
    return (args.store?.list<PredictSnapshot, PredictCtx>() ?? []).some(
      (run) =>
        run.flowId.startsWith(`${args.groupId}/`) &&
        (awaitsReceipt(run) || run.steps.some((step) => step.outcome.status === "awaiting-signature")),
    );
  }

  function loadRecord(): GroupRecord | "invalid" | undefined {
    const stored = args.store?.load<unknown, unknown>(args.groupId);
    if (!stored) return undefined;
    if (stored.adapterId !== GROUP_ADAPTER_ID || !isRecord(stored.snapshot)) return "invalid";
    return stored.snapshot;
  }

  /** Why a session still to run cannot be signed against what the run froze, if it cannot. */
  function changed(): GroupFailureReason | undefined {
    if (!record) return "unknown";
    let live: readonly GroupMember[];
    try {
      live = args.members();
    } catch {
      return "sessions-changed";
    }
    for (const [index, frozen] of record.members.entries()) {
      if ((record.request.shares[index] ?? 0n) === 0n || record.ended[frozen.sessionId]) continue;
      const now = live.find((each) => each.sessionId === frozen.sessionId);
      if (!now) return "sessions-changed";
      if (now.ctx.owner.toLowerCase() !== frozen.ctx.owner.toLowerCase()) return "wrong-wallet";
      if (now.ctx.chainId !== frozen.ctx.chainId) return "wrong-chain";
      if (!sameMember(frozen, now)) return "sessions-changed";
    }
    return undefined;
  }

  /** The sub-runs from the frozen record, once each session still to run reads as it was frozen. */
  function replan(): boolean {
    const why = changed();
    if (why) {
      phase = "stopped";
      fail(why, advance);
      return false;
    }
    try {
      subs = planGroup(record!.members, record!.request, record!.skipped);
      return true;
    } catch {
      phase = "stopped";
      fail("unknown");
      return false;
    }
  }

  /** The sub-run's context as frozen, under the account connected now, which every send is checked against. */
  function liveCtx(sub: SubRun): PredictCtx {
    try {
      const now = args.members().find((each) => each.sessionId === sub.sessionId)?.ctx;
      return now ? { ...sub.ctx, chainId: now.chainId, owner: now.owner } : sub.ctx;
    } catch {
      return sub.ctx;
    }
  }

  function finish() {
    if (record) {
      clearSubRuns(record.runId, record.members);
      args.store?.clear(args.groupId);
    }
    current = undefined;
    phase = "complete";
    notify();
  }

  /** Records how `sub` ended, then goes on to the next sub-run once the sub-run's own events are done. */
  function end(sub: SubRun, outcome: SubRunEnd, funded: boolean) {
    if (!record || current?.sub.sessionId !== sub.sessionId || current.ending) return;
    current.ending = true;
    record.ended[sub.sessionId] = outcome;
    if (outcome.state === "idle" && !funded) record.skipped.push(sub.sessionId);
    const saved = save();
    const ending = current.driver;
    queueMicrotask(() => {
      if (disposed || current?.driver !== ending) return;
      current = undefined;
      if (outcome.state !== "settled") ending.reset();
      ending.dispose();
      if (!saved) {
        phase = "stopped";
        fail("storage");
        return;
      }
      advance();
    });
  }

  function open(sub: SubRun): PredictDriver {
    const ids = subRunStepIds(sub);
    const maySend = args.maySend;
    const frozen = record!.members.find((each) => each.sessionId === sub.sessionId)!;
    const driver = createPredictRun({
      gateway: args.gateway,
      reader: args.reader,
      quoter: args.quoter,
      creditsQuoter: args.creditsQuoter,
      flowId: flowOf(sub),
      ctx: () => liveCtx(sub),
      snapshot: () => sub.request,
      store: args.store,
      ownership: args.ownership,
      ...(maySend ? { maySend: () => maySend(sub.sessionId) } : {}),
      sessionOptions: () => frozen.sessionOptions,
      stepIds: ids,
      assertListed: (tx, from) => assertSubRunListed({ sub, tx, from }),
      // in the task the orchestrator clears the sub-run's own record in
      onComplete: () => end(sub, { state: "settled", batches: driver.getProgress().batches }, true),
    });
    current = { sub, driver };
    phase = "running";
    driver.subscribe(() => {
      if (current?.driver !== driver) return;
      const progress = driver.getProgress();
      const stopped = stopReason(progress);
      if (stopped) {
        // read from the steps, which a recovered run restores settled, not from what this tab sent
        const funded = progress.steps.some(
          (row) => (row.id === ids.deposit || row.id === ids.addCredits) && row.state === "success",
        );
        const outcome: SubRunEnd =
          progress.batchesDone > 0
            ? { state: "partial", stopped, batches: progress.batches, batchesDone: progress.batchesDone }
            : { state: "idle", idle: stopped };
        end(sub, outcome, funded);
      }
      notify();
    });
    return driver;
  }

  /**
   * Opens `sub`, which carries the deposit, once the trade wallet holds what the popup counted on it for every sub-run
   * left. With less, nothing of the group has been signed, so its record is dropped as a single run's start is.
   */
  function pinThenOpen(sub: SubRun) {
    phase = "pinning";
    notify();
    const draw = walletDraw(subs.slice(subs.indexOf(sub)));
    void Promise.all([
      args.reader.collateralBalance(sub.ctx.executor),
      args.reader.creditsBalance(sub.ctx.executor),
    ]).then(
      ([collateral, credits]) => {
        if (disposed || phase !== "pinning") return;
        if (collateral < draw.collateral || credits < draw.credits) {
          args.store?.clear(args.groupId);
          record = undefined;
          subs = [];
          phase = "idle";
          fail("balance");
          return;
        }
        open(sub).start(held?.[sub.sessionId]);
        notify();
      },
      () => {
        if (disposed || phase !== "pinning") return;
        phase = "stopped";
        fail("rpc", advance);
      },
    );
  }

  /** Starts the first sub-run that has not ended, or finishes the run. */
  function advance() {
    if (!record || !replan()) return;
    const sub = subs.find((each) => !record!.ended[each.sessionId]);
    if (!sub) {
      finish();
      return;
    }
    const payer = subs.find((each) => !record!.skipped.includes(each.sessionId));
    if (sub === payer && !storedRun(flowOf(sub))) {
      pinThenOpen(sub);
      return;
    }
    open(sub).start(held?.[sub.sessionId]);
    notify();
  }

  /** Loads the stored group run and holds it for review: nothing is signed until `resume`. */
  function recoverGroup() {
    if (!record || !replan()) return;
    recovered = true;
    const sub = subs.find((each) => !record!.ended[each.sessionId]);
    if (!sub) {
      finish();
      return;
    }
    if (storedRun(flowOf(sub))) open(sub).recover();
    else phase = "review";
    notify();
  }

  /** Takes up the stored group run, if there is one; false when there is none to take up. */
  function takeUpStored(): boolean {
    const stored = loadRecord();
    if (stored === undefined) {
      if (!hasPendingSubRun()) return false;
      phase = "stopped";
      fail("pending");
      return true;
    }
    if (stored === "invalid") {
      phase = "stopped";
      fail("unknown");
      return true;
    }
    record = stored;
    // Reconciliation can settle the child that kept an expired group readable.
    if (!save()) {
      phase = "stopped";
      fail("storage");
      return true;
    }
    recoverGroup();
    return true;
  }

  function startFresh() {
    let request: GroupRequest;
    let members: GroupMember[];
    try {
      const shown = args.request();
      request = { ...shown, shares: [...shown.shares], slippage: { ...shown.slippage } };
      members = args.members().map(freeze);
      subs = planGroup(members, request);
    } catch {
      subs = [];
      fail("unknown");
      return;
    }
    clearEarlierRuns();
    record = { runId: newRunId(), request, members, ended: {}, skipped: [] };
    recovered = false;
    // saved before any sub-run can sign, so a resume finds the shares frozen here
    if (!save()) {
      record = undefined;
      subs = [];
      fail("storage");
      return;
    }
    advance();
  }

  const loaded = () => phase === "idle" || phase === "complete";

  /** True while nothing of the current sub-run is in flight and no send of any sub-run awaits its outcome. */
  function mayReset(): boolean {
    if (phase === "claiming" || phase === "pinning") return false;
    if (hasPendingSubRun()) return false;
    if (current) {
      const progress = current.driver.getProgress();
      if (!["halted", "moved", "review", "idle"].includes(progress.stage)) return false;
      if (progress.pendingHash || progress.unanswered) return false;
      const reason = progress.failure?.reason;
      if (reason === "pending" || reason === "deposit-unconfirmed") return false;
    }
    const stored = record ?? loadRecord();
    if (!stored || stored === "invalid") return true;
    return stored.members.every(({ sessionId }) => {
      const run = storedRun(subFlowId(stored.runId, sessionId));
      return !run || !awaitsReceipt(run);
    });
  }

  function throwAway() {
    const stored = record ?? loadRecord();
    const ending = current?.driver;
    current = undefined;
    ending?.reset();
    ending?.dispose();
    if (stored && stored !== "invalid") clearSubRuns(stored.runId, stored.members);
    args.store?.clear(args.groupId);
    record = undefined;
    subs = [];
    held = undefined;
    recovered = false;
    failure = undefined;
    retryFailed = undefined;
    phase = "idle";
    notify();
  }

  return {
    start(heldTo) {
      if (disposed || !loaded()) return;
      claimed(() => {
        if (disposed || !loaded()) return;
        failure = undefined;
        retryFailed = undefined;
        held = heldTo;
        if (!takeUpStored()) startFresh();
      });
    },

    confirm() {
      if (phase === "running") current?.driver.confirm();
    },

    recover() {
      if (disposed || !loaded() || (loadRecord() === undefined && !hasPendingSubRun())) return;
      claimed(() => {
        if (disposed || !loaded()) return;
        failure = undefined;
        retryFailed = undefined;
        takeUpStored();
      });
    },

    resume(heldTo) {
      if (disposed) return;
      if (phase === "review") {
        held = heldTo;
        advance();
        return;
      }
      if (phase === "running" && current?.driver.getProgress().stage === "review") {
        held = heldTo;
        current.driver.resume(heldTo?.[current.sub.sessionId]);
      }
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
      if (phase !== "running" || !current) return;
      const progress = current.driver.getProgress();
      if (!progress.failure) return;
      if (progress.failure.retryable) {
        current.driver.retry(held?.[current.sub.sessionId]);
        return;
      }
      // a sub-run that stopped before its run was stored signed nothing, so it starts again from its slice
      if (args.store && !storedRun(flowOf(current.sub))) {
        const stopped = current.driver;
        current = undefined;
        stopped.dispose();
        advance();
      }
    },

    reset() {
      if (disposed || !mayReset()) return;
      if (!owned) {
        claimed(() => {
          if (!disposed && mayReset()) throwAway();
        });
        return;
      }
      throwAway();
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

"use client";

import { createFlowRunStore, createMemoryStorage, type FlowRunStore, type TxGateway } from "@foresight/tx-orchestrator";

import type { ExactInputQuoter, SwapQuoter } from "@/lib/swap/types";

import { createPredictRun } from "./driver";
import {
  closeEntry,
  done,
  endOf,
  funded,
  readJournal,
  subRunFlowId,
  subRunStore,
  updateJournal,
  writeJournal,
  type GroupJournal,
  type JournalEntry,
  type StoredJournal,
  type SubRunEnd,
  type SubRunStopReason,
} from "./groupJournal";
import { unsettledRun } from "./interrupted";
import type { RunOwnership } from "./ownership";
import type { PredictDriver, PredictFailureReason, PredictProgress, PredictStage, StepState } from "./types";
import {
  assertSubRunListed,
  GroupWalletError,
  planGroup,
  sameMember,
  subRunStepIds,
  walletDraw,
  type GroupMember,
  type GroupRequest,
  type SubRun,
} from "../flow/group";
import { unsettledMarkets } from "../flow/plan";
import type { HeldTo, MovedPlans, PredictCtx, PredictReader } from "../flow/types";

/** What became of one session's sub-run. `idle`: it ended with its share unspent, for `idle`'s reason. */
export type SubRunState = "pending" | "running" | "settled" | "partial" | "idle" | "moved" | "halted";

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
  /** At `moved`: the child markets, lowercased, of every batch still to land, which a confirm trades. */
  unsettled?: string[];
  /** What the running sub-run is held to now, a confirm at moved included. */
  held?: HeldTo;
  batches: number;
  batchesDone: number;
}

/**
 * `sessions-changed`: a session still to run reads, now, with other contracts or options than the run froze.
 * `disconnected`: no wallet is connected, so no session can be read.
 */
export type GroupFailureReason = PredictFailureReason | "sessions-changed" | "disconnected";

export interface GroupPredictProgress {
  stage: PredictStage;
  /** One per member with a share, in the order they run. */
  subRuns: SubRunProgress[];
  failure?: { reason: GroupFailureReason; retryable: boolean };
  /** The request of a group run restored from storage. It, not the popup's form, is what the run signs. */
  recovered?: GroupRequest;
  /** `retry()` would go on from the current stop. */
  mayRetry?: true;
  /** `reset()` would throw the run away: nothing is in flight and no stored send awaits its outcome. */
  mayDiscard?: true;
  /** A send of the run awaits its outcome, the current sub-run's or a stored one; `resume()` reads it before signing. */
  checksSend?: true;
  /** The trade wallet and funds steps, which the first sub-run to send carries for the whole group; absent before. */
  setup?: GroupSetup;
}

export interface GroupSetup {
  wallet?: StepState;
  funds?: StepState;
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
   * Throws the group run away, so the next start plans from the form. Refused while a sub-run reads the chain or the
   * wallet is open, and while any sub-run holds a send whose outcome is unread.
   */
  reset(): void;
  dispose(): void;
  getProgress(): GroupPredictProgress;
  subscribe(listener: () => void): () => void;
}

type Phase = "idle" | "claiming" | "review" | "pinning" | "running" | "stopped" | "complete";

/** What a group run froze at start; every sub-run plans and signs against it. */
interface Frozen {
  members: GroupMember[];
  request: GroupRequest;
}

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

function stopReason(progress: PredictProgress): SubRunStopReason | undefined {
  if (progress.stage !== "halted" || progress.pendingHash || progress.unanswered) return undefined;
  const reason = progress.failure?.reason;
  return reason === "no-route" || reason === "at-estimates" ? reason : undefined;
}

/** True while a stored step has a wallet prompt or a hash with no receipt read, or a held send has no answer read. */
const inFlight = (stored: StoredJournal) =>
  Object.keys(stored.snapshot.unanswered ?? {}).length > 0 ||
  stored.steps.some((step) => step.outcome.status === "submitted" || step.outcome.status === "awaiting-signature");

const isClosed = (entry: JournalEntry | undefined): entry is Extract<JournalEntry, { state: "closed" }> =>
  entry?.state === "closed";

/** Sessions that ended idle with no funding landed, whose deposit and credits transfer pass to the next. */
const skippedOf = (journal: GroupJournal): string[] =>
  Object.entries(journal.entries).flatMap(([sessionId, entry]) => {
    if (!isClosed(entry)) return [];
    const ids = subRunStepIds({ sessionId });
    return endOf(entry, ids).state === "idle" && !funded(entry.steps, ids) ? [sessionId] : [];
  });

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
  /** The clock of every sub-run and of the times its records keep. */
  now?: () => number;
}): GroupPredictDriver {
  const store =
    args.store ?? createFlowRunStore({ storage: createMemoryStorage(), unsettled: unsettledRun, now: args.now });
  const now = args.now ?? Date.now;
  const listeners = new Set<() => void>();
  let phase: Phase = "idle";
  let frozen: Frozen | undefined;
  let subs: SubRun[] = [];
  let current: { sub: SubRun; driver: PredictDriver; ending?: true } | undefined;
  let held: GroupHeldTo | undefined;
  let recovered = false;
  let failure: GroupPredictProgress["failure"];
  let retryFailed: (() => void) | undefined;
  let owned = !args.ownership;
  let release: (() => void) | undefined;
  /** Sub-run claims on this tab's hold of the group not yet let go; the group lets go only after the last. */
  let leases = 0;
  let disposed = false;
  let cached: GroupPredictProgress = { stage: "idle", subRuns: [] };
  /** The entries as last read or written, for the progress shown once the record is gone; nothing decides on them. */
  let shownEntries: GroupJournal["entries"] = {};

  /** The stored record, or undefined when it is absent, expired or not a group run. */
  function journal(): GroupJournal | undefined {
    const stored = readJournal(store, args.groupId);
    if (!stored || stored === "invalid") return undefined;
    shownEntries = stored.snapshot.entries;
    return stored.snapshot;
  }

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

  function subRunProgress(sub: SubRun, entries: GroupJournal["entries"]): SubRunProgress {
    const base = { sessionId: sub.sessionId, share: sub.share };
    const entry = entries[sub.sessionId];
    if (isClosed(entry)) {
      const end = endOf(entry, subRunStepIds(sub));
      if (end.state === "settled") return { ...base, state: "settled", batches: end.batches, batchesDone: end.batches };
      if (end.state === "idle") return { ...base, state: "idle", idle: end.idle, batches: 0, batchesDone: 0 };
      return { ...base, ...end };
    }
    if (current?.sub.sessionId !== sub.sessionId) return { ...base, state: "pending", batches: 0, batchesDone: 0 };
    const progress = current.driver.getProgress();
    const counts = { batches: progress.batches, batchesDone: progress.batchesDone };
    const holds = progress.held ? { held: progress.held } : {};
    if (progress.stage === "moved") {
      const run = entry?.state === "open" ? entry.run : undefined;
      const landed = new Set(run?.steps.filter((step) => done(step.outcome)).map((step) => step.stepId));
      const unsettled = run ? { unsettled: unsettledMarkets(run.snapshot, landed, subRunStepIds(sub)) } : {};
      return { ...base, state: "moved", moved: progress.moved, ...unsettled, ...holds, ...counts };
    }
    return { ...base, state: progress.failure ? "halted" : "running", ...holds, ...counts };
  }

  /** A step a live sub-run is on reads as it stands; one a closed entry stored reads as done once confirmed. */
  function setupOf(entries: GroupJournal["entries"]): GroupSetup {
    const live = current ? { steps: current.driver.getProgress().steps, ids: subRunStepIds(current.sub) } : undefined;
    const stateOf = (pick: (ids: ReturnType<typeof subRunStepIds>) => string[]): StepState | undefined => {
      const rows = live ? live.steps.filter((step) => pick(live.ids).includes(step.id)) : [];
      if (rows.length > 0) {
        const states = rows.map((row) => row.state);
        if (states.includes("error")) return "error";
        if (states.includes("running")) return "running";
        return states.every((state) => state === "success") ? "success" : "pending";
      }
      const stored = subs.some((sub) => {
        const entry = entries[sub.sessionId];
        const ids = pick(subRunStepIds(sub));
        return entry?.state === "closed" && entry.steps.some((step) => ids.includes(step.stepId) && done(step.outcome));
      });
      return stored ? "success" : undefined;
    };
    const wallet = stateOf((ids) => [ids.createExecutor]);
    const funds = stateOf((ids) => [ids.addCredits, ids.deposit]);
    return { ...(wallet ? { wallet } : {}), ...(funds ? { funds } : {}) };
  }

  function notify() {
    const shown = failure ?? (phase === "running" ? current?.driver.getProgress().failure : undefined);
    const entries = (subs.length > 0 ? journal()?.entries : undefined) ?? shownEntries;
    cached = {
      stage: stage(),
      subRuns: subs.map((sub) => subRunProgress(sub, entries)),
      ...(shown ? { failure: shown } : {}),
      ...(recovered && frozen ? { recovered: frozen.request } : {}),
      ...(!disposed && mayRetry() ? { mayRetry: true as const } : {}),
      ...(!disposed && mayReset() ? { mayDiscard: true as const } : {}),
      ...(!disposed && sendUnread() ? { checksSend: true as const } : {}),
    };
    const setup = setupOf(entries);
    if (setup.wallet || setup.funds) cached = { ...cached, setup };
    for (const listener of listeners) listener();
  }

  function fail(reason: GroupFailureReason, retry?: () => void) {
    failure = { reason, retryable: Boolean(retry) };
    retryFailed = retry;
    notify();
  }

  function letGoOnceFree() {
    if (!disposed || leases > 0) return;
    const letGo = release;
    release = undefined;
    letGo?.();
  }

  /** Each sub-run's claim on its tab, which this tab's hold of the group answers. */
  const delegated: RunOwnership = {
    claim() {
      if (disposed || !owned) return Promise.resolve(null);
      leases += 1;
      let holding = true;
      return Promise.resolve(() => {
        if (!holding) return;
        holding = false;
        leases -= 1;
        letGoOnceFree();
      });
    },
    heldElsewhere: () => Promise.resolve(false),
    heldHere: () => true,
  };

  /** Runs `then` once this tab holds the group, or reports it held by another tab or by this tab's open prompt. */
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
          fail(args.ownership!.heldHere(args.groupId) ? "prompt-open" : "elsewhere", () => claimed(then));
          return;
        }
        release = letGo;
        owned = true;
        then();
        // the claim showed quoting; a `then` that finds nothing to do leaves the phase it came from
        notify();
      });
  }

  /** Why a session still to run cannot be signed against what the run froze, if it cannot. */
  function changed(stored: GroupJournal): GroupFailureReason | undefined {
    if (!frozen) return "unknown";
    let live: readonly GroupMember[];
    try {
      live = args.members();
    } catch (error) {
      return error instanceof GroupWalletError ? "disconnected" : "sessions-changed";
    }
    for (const [index, member] of frozen.members.entries()) {
      if ((frozen.request.shares[index] ?? 0n) === 0n || isClosed(stored.entries[member.sessionId])) continue;
      const read = live.find((each) => each.sessionId === member.sessionId);
      if (!read) return "sessions-changed";
      if (read.ctx.owner.toLowerCase() !== member.ctx.owner.toLowerCase()) return "wrong-wallet";
      if (read.ctx.chainId !== member.ctx.chainId) return "wrong-chain";
      if (!sameMember(member, read)) return "sessions-changed";
    }
    return undefined;
  }

  /**
   * The stored record and the sub-runs planned from what was frozen, once each session still to run reads as frozen.
   * A session read otherwise stops the run, and `again` is its retry.
   */
  function replan(again: () => void): GroupJournal | undefined {
    const stored = journal();
    if (!stored) {
      phase = "stopped";
      fail("storage");
      return undefined;
    }
    const why = changed(stored);
    if (why) {
      phase = "stopped";
      fail(why, again);
      return undefined;
    }
    try {
      subs = planGroup(frozen!.members, frozen!.request, skippedOf(stored));
      return stored;
    } catch (error) {
      console.error("Group prediction could not be planned:", error);
      phase = "stopped";
      fail("unknown");
      return undefined;
    }
  }

  /** The sub-run's context as frozen, under the account connected now, which every send is checked against. */
  function liveAccount(sub: SubRun): PredictCtx {
    try {
      const live = args.members().find((each) => each.sessionId === sub.sessionId)?.ctx;
      return live ? { ...sub.ctx, chainId: live.chainId, owner: live.owner } : sub.ctx;
    } catch {
      return sub.ctx;
    }
  }

  function finish() {
    try {
      store.clear(args.groupId);
    } catch {
      // a record left behind holds only closed entries, which a later visit finishes again
    }
    current = undefined;
    phase = "complete";
    notify();
  }

  /** Closes `sub`'s entry with how it ended, then goes on to the next sub-run once the sub-run's own events are done. */
  function end(sub: SubRun, outcome: SubRunEnd) {
    if (current?.sub.sessionId !== sub.sessionId || current.ending) return;
    current.ending = true;
    let saved = true;
    try {
      shownEntries = updateJournal(store, args.groupId, (stored) => closeEntry(stored, sub.sessionId, outcome)).entries;
    } catch {
      saved = false;
    }
    const ending = current.driver;
    queueMicrotask(() => {
      if (disposed || current?.driver !== ending) return;
      current = undefined;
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
    const member = frozen!.members.find((each) => each.sessionId === sub.sessionId)!;
    const driver = createPredictRun({
      gateway: args.gateway,
      reader: args.reader,
      quoter: args.quoter,
      creditsQuoter: args.creditsQuoter,
      flowId: subRunFlowId(args.groupId, sub.sessionId),
      ctx: () => liveAccount(sub),
      snapshot: () => sub.request,
      store: subRunStore(store, args.groupId, sub.sessionId, now),
      ...(args.now ? { now: args.now } : {}),
      ...(args.ownership ? { ownership: delegated } : {}),
      ...(maySend ? { maySend: () => maySend(sub.sessionId) } : {}),
      sessionOptions: () => member.sessionOptions,
      stepIds: ids,
      assertListed: (tx, from) => assertSubRunListed({ sub, tx, from }),
      onComplete: () => end(sub, { state: "settled", batches: driver.getProgress().batches }),
    });
    current = { sub, driver };
    phase = "running";
    driver.subscribe(() => {
      if (current?.driver !== driver) return;
      const progress = driver.getProgress();
      const stopped = stopReason(progress);
      if (stopped) {
        end(
          sub,
          progress.batchesDone > 0
            ? { state: "partial", stopped, batches: progress.batches, batchesDone: progress.batchesDone }
            : { state: "idle", idle: stopped },
        );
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
          try {
            store.clear(args.groupId);
          } catch {
            // the record holds no entry that signed anything, so a later visit plans it again
          }
          frozen = undefined;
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

  /** Goes on with the first sub-run whose entry is not closed: a pending one starts from its slice, an open one recovers. */
  function advance() {
    const stored = replan(advance);
    if (!stored) return;
    const sub = subs.find((each) => !isClosed(stored.entries[each.sessionId]));
    if (!sub) {
      finish();
      return;
    }
    const entry = stored.entries[sub.sessionId];
    if (entry?.state !== "open" && entry?.state !== "pending") {
      phase = "stopped";
      fail("unknown");
      return;
    }
    const skipped = skippedOf(stored);
    if (entry.state === "pending" && subs.find((each) => !skipped.includes(each.sessionId)) === sub) {
      pinThenOpen(sub);
      return;
    }
    if (entry.state === "open") open(sub).recover();
    else open(sub).start(held?.[sub.sessionId]);
    notify();
  }

  /** Holds the stored group run for review: nothing is signed until `resume`. */
  function recoverGroup() {
    const stored = replan(recoverGroup);
    if (!stored) return;
    recovered = true;
    const sub = subs.find((each) => !isClosed(stored.entries[each.sessionId]));
    if (!sub) {
      finish();
      return;
    }
    if (stored.entries[sub.sessionId]?.state === "open") open(sub).recover();
    else phase = "review";
    notify();
  }

  /** Takes up the stored group run, if there is one; false when there is none to take up. */
  function takeUpStored(): boolean {
    const stored = readJournal(store, args.groupId);
    if (stored === null) return false;
    if (stored === "invalid") {
      phase = "stopped";
      fail("unknown");
      return true;
    }
    frozen = { members: stored.snapshot.members, request: stored.snapshot.request };
    recoverGroup();
    return true;
  }

  function startFresh() {
    let next: Frozen;
    try {
      const shown = args.request();
      next = {
        request: { ...shown, shares: [...shown.shares], slippage: { ...shown.slippage } },
        members: args.members().map(freeze),
      };
      subs = planGroup(next.members, next.request);
    } catch (error) {
      console.error("Group prediction could not be planned:", error);
      subs = [];
      fail("unknown");
      return;
    }
    recovered = false;
    shownEntries = {};
    // written before any sub-run can sign, so a resume finds the shares frozen here
    try {
      writeJournal(store, args.groupId, {
        ...next,
        entries: Object.fromEntries(subs.map((sub) => [sub.sessionId, { state: "pending" }])),
      });
    } catch {
      subs = [];
      fail("storage");
      return;
    }
    frozen = next;
    advance();
  }

  const loaded = () => phase === "idle" || phase === "complete";

  /** What `retry()` checks before it acts. */
  function mayRetry(): boolean {
    if (failure) return retryFailed !== undefined;
    if (phase !== "running" || !current) return false;
    const stop = current.driver.getProgress().failure;
    if (!stop) return false;
    return stop.retryable || journal()?.entries[current.sub.sessionId]?.state === "pending";
  }

  /** True while nothing of the current sub-run is in flight and no stored send of any sub-run awaits its outcome. */
  function mayReset(): boolean {
    if (phase === "claiming" || phase === "pinning") return false;
    if (current) {
      const progress = current.driver.getProgress();
      if (!["halted", "moved", "review", "idle"].includes(progress.stage)) return false;
      const reason = progress.failure?.reason;
      if (reason === "pending" || reason === "deposit-unconfirmed") return false;
    }
    return !sendUnread();
  }

  /** True while the current sub-run holds a send with no outcome read, or any stored sub-run does. */
  function sendUnread(): boolean {
    const progress = current?.driver.getProgress();
    if (progress?.pendingHash || progress?.unanswered) return true;
    const stored = readJournal(store, args.groupId);
    return stored !== null && stored !== "invalid" && inFlight(stored);
  }

  function throwAway() {
    const ending = current?.driver;
    current = undefined;
    ending?.dispose();
    try {
      store.clear(args.groupId);
    } catch {
      // the record stays as last written, which a later visit reviews before anything is signed
    }
    frozen = undefined;
    subs = [];
    shownEntries = {};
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
      if (disposed || !loaded() || readJournal(store, args.groupId) === null) return;
      claimed(() => {
        if (disposed || !loaded()) return;
        failure = undefined;
        retryFailed = undefined;
        takeUpStored();
      });
    },

    resume(heldTo) {
      if (disposed) return;
      if (heldTo) held = heldTo;
      if (phase === "review") {
        advance();
        return;
      }
      if (phase === "running" && current?.driver.getProgress().stage === "review") {
        current.driver.resume(held?.[current.sub.sessionId]);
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
      // a sub-run whose entry is still pending signed nothing, so it starts again from its slice
      if (journal()?.entries[current.sub.sessionId]?.state === "pending") {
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
      letGoOnceFree();
    },

    getProgress: () => cached,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

import type {
  FlowRunStore,
  PersistedFlowRun,
  PersistedFlowRunInput,
  StepOutcome,
  StepSummary,
} from "@foresight/tx-orchestrator";

import type { GroupMember, GroupRequest } from "../flow/group";
import type { StepIds } from "../flow/stepIds";
import type { PredictCtx, PredictSnapshot, UnansweredSend } from "../flow/types";

export const GROUP_ADAPTER_ID = "predict-group";

export type SubRunStopReason = "no-route" | "at-estimates";

/** How a sub-run ended. A reason is missing where the tab closed before the group wrote it. */
export type SubRunEnd =
  | { state: "settled"; batches: number }
  | { state: "idle"; idle?: SubRunStopReason }
  | { state: "partial"; stopped?: SubRunStopReason; batches: number; batchesDone: number };

/** A sub-run's record as its driver last wrote it, with the time of that write. */
export type OpenRun = PersistedFlowRunInput<PredictSnapshot, PredictCtx> & { persistedAt: number };

/**
 * `pending`: frozen, never written by its sub-run, so nothing of it was signed. `open`: its sub-run's record.
 * `closed`: ended, with the steps it last stored; never reopened.
 */
export type JournalEntry =
  | { state: "pending" }
  | { state: "open"; run: OpenRun }
  | { state: "closed"; steps: StepSummary[]; end?: SubRunEnd };

/** One grouped run: what it froze, and one entry per session with a share. */
export interface GroupJournal {
  request: GroupRequest;
  members: GroupMember[];
  entries: Record<string, JournalEntry>;
  /** The open entries' held sends by session id; the store keeps the record past its expiry while any is set. */
  unanswered?: Record<string, Record<string, UnansweredSend>>;
}

export type StoredJournal = PersistedFlowRun<GroupJournal, Record<string, never>>;

/** A write the journal refuses: no group record to write into, or a sub-run that already ended. */
export class JournalWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JournalWriteError";
  }
}

export const subRunFlowId = (groupId: string, sessionId: string) => `${groupId}/${sessionId}`;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function isEntry(value: unknown): value is JournalEntry {
  if (!isObject(value)) return false;
  if (value.state === "pending") return true;
  if (value.state === "closed") return Array.isArray(value.steps);
  if (value.state !== "open" || !isObject(value.run)) return false;
  const run = value.run;
  return (
    typeof run.flowId === "string" &&
    typeof run.adapterId === "string" &&
    typeof run.persistedAt === "number" &&
    Array.isArray(run.steps) &&
    isObject(run.snapshot) &&
    isObject(run.ctx) &&
    ["running", "paused", "failed"].includes(String(run.status))
  );
}

function isJournal(value: unknown): value is GroupJournal {
  if (!isObject(value)) return false;
  const { members, request, entries } = value as Partial<GroupJournal>;
  return (
    Array.isArray(members) &&
    Array.isArray(request?.shares) &&
    isObject(entries) &&
    Object.values(entries).every(isEntry)
  );
}

/** The group's record; null when absent or expired, "invalid" when the key holds something else. */
export function readJournal(store: FlowRunStore, groupId: string): StoredJournal | "invalid" | null {
  const stored = store.load<unknown, unknown>(groupId);
  if (!stored) return null;
  if (stored.adapterId !== GROUP_ADAPTER_ID || !isJournal(stored.snapshot)) return "invalid";
  return stored as StoredJournal;
}

/** Writes `journal` whole, with the open entries' steps and held sends raised to the top for the store's expiry. */
export function writeJournal(store: FlowRunStore, groupId: string, journal: GroupJournal): void {
  const open = Object.entries(journal.entries).flatMap(([sessionId, entry]) =>
    entry.state === "open" ? [[sessionId, entry.run] as const] : [],
  );
  const unanswered = Object.fromEntries(
    open.flatMap(([sessionId, run]) =>
      Object.keys(run.snapshot.unanswered ?? {}).length > 0 ? [[sessionId, run.snapshot.unanswered!]] : [],
    ),
  );
  const { unanswered: _stale, ...rest } = journal;
  store.save<GroupJournal, Record<string, never>>({
    flowId: groupId,
    adapterId: GROUP_ADAPTER_ID,
    snapshot: Object.keys(unanswered).length > 0 ? { ...rest, unanswered } : rest,
    ctx: {},
    steps: open.flatMap(([, run]) => run.steps),
    status: "running",
  });
}

/** Reads the stored record, applies `change` and writes the result; throws when there is no record to change. */
export function updateJournal(
  store: FlowRunStore,
  groupId: string,
  change: (journal: GroupJournal) => GroupJournal,
): GroupJournal {
  const stored = readJournal(store, groupId);
  if (stored === null) throw new JournalWriteError(`No group record is stored for ${groupId}.`);
  if (stored === "invalid") throw new JournalWriteError(`The record stored for ${groupId} is not a group run.`);
  const next = change(stored.snapshot);
  writeJournal(store, groupId, next);
  return next;
}

const withEntry = (journal: GroupJournal, sessionId: string, entry: JournalEntry): GroupJournal => ({
  ...journal,
  entries: { ...journal.entries, [sessionId]: entry },
});

/** Closes `sessionId`'s entry with `end`, keeping the steps it last stored. */
export const closeEntry = (journal: GroupJournal, sessionId: string, end: SubRunEnd): GroupJournal => {
  const entry = journal.entries[sessionId];
  const steps = entry?.state === "open" ? entry.run.steps : entry?.state === "closed" ? entry.steps : [];
  return withEntry(journal, sessionId, { state: "closed", steps, end });
};

const done = (outcome: StepOutcome) => outcome.status === "confirmed" || outcome.status === "skipped";

/** True when `steps` hold a settled deposit or credits transfer: the group's funding landed in this sub-run. */
export const funded = (steps: readonly StepSummary[], ids: StepIds): boolean =>
  steps.some((step) => (step.stepId === ids.deposit || step.stepId === ids.addCredits) && done(step.outcome));

/** How a closed entry ended: as the group wrote it, else as its last stored steps show. */
export function endOf(entry: Extract<JournalEntry, { state: "closed" }>, ids: StepIds): SubRunEnd {
  if (entry.end) return entry.end;
  const batches = entry.steps.filter((step) => step.stepId.startsWith(ids.batchPrefix));
  const batchesDone = batches.filter((step) => step.outcome.status === "confirmed").length;
  if (entry.steps.length > 0 && entry.steps.every((step) => done(step.outcome))) {
    return { state: "settled", batches: batches.length };
  }
  return batchesDone > 0 ? { state: "partial", batches: batches.length, batchesDone } : { state: "idle" };
}

/**
 * One sub-run's store: its record lives in `sessionId`'s entry of the group's record, which every write reads and
 * writes whole. A clear closes the entry. Only an open entry loads, and a write to a closed entry or to no record
 * throws, so a driver whose sub-run ended cannot store it again.
 */
export function subRunStore(
  store: FlowRunStore,
  groupId: string,
  sessionId: string,
  now: () => number = Date.now,
): FlowRunStore {
  const flowId = subRunFlowId(groupId, sessionId);

  function load<TSnapshot, TCtx>(id: string): PersistedFlowRun<TSnapshot, TCtx> | null {
    if (id !== flowId) return null;
    const stored = readJournal(store, groupId);
    if (stored === null || stored === "invalid") return null;
    const entry = stored.snapshot.entries[sessionId];
    if (entry?.state !== "open") return null;
    return {
      ...entry.run,
      flowId,
      version: stored.version,
      expiresAt: stored.expiresAt,
    } as unknown as PersistedFlowRun<TSnapshot, TCtx>;
  }

  function clear(id: string) {
    if (id !== flowId) return;
    const stored = readJournal(store, groupId);
    if (stored === null || stored === "invalid") return;
    const entry = stored.snapshot.entries[sessionId];
    if (entry?.state !== "open") return;
    writeJournal(store, groupId, withEntry(stored.snapshot, sessionId, { state: "closed", steps: entry.run.steps }));
  }

  return {
    save(run) {
      if (run.flowId !== flowId) throw new JournalWriteError(`This store holds ${flowId}, not ${run.flowId}.`);
      const {
        version: _version,
        persistedAt: _persistedAt,
        expiresAt: _expiresAt,
        ...input
      } = run as PersistedFlowRunInput<unknown, unknown> & Partial<PersistedFlowRun<unknown, unknown>>;
      updateJournal(store, groupId, (journal) => {
        const entry = journal.entries[sessionId];
        if (!entry) throw new JournalWriteError(`${sessionId} has no entry in ${groupId}.`);
        if (entry.state === "closed") throw new JournalWriteError(`${sessionId}'s sub-run in ${groupId} has ended.`);
        return withEntry(journal, sessionId, {
          state: "open",
          run: { ...(input as PersistedFlowRunInput<PredictSnapshot, PredictCtx>), persistedAt: now() },
        });
      });
    },
    load,
    list<TSnapshot, TCtx>() {
      const own = load<TSnapshot, TCtx>(flowId);
      return own ? [own] : [];
    },
    clear,
    clearAll: () => clear(flowId),
  };
}

import {
  createFlowRunStore,
  createMemoryStorage,
  type FlowRunStore,
  type PersistedFlowRunInput,
  type StepOutcome,
  type StepSummary,
} from "@foresight/tx-orchestrator";
import { describe, expect, it } from "vitest";

import { ctx, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import { subRunStepIds } from "../../flow/group";
import type { PredictCtx, PredictSnapshot, UnansweredSend } from "../../flow/types";
import {
  closeEntry,
  endOf,
  funded,
  JournalWriteError,
  readJournal,
  subRunStore,
  updateJournal,
  writeJournal,
  type GroupJournal,
  type StoredJournal,
} from "../groupJournal";
import { unsettledRun } from "../interrupted";

const HOUR = 60 * 60 * 1000;
const GROUP = "g";
const A = "session-0";
const B = "session-1";
const ids = subRunStepIds({ sessionId: A });

function harness(opts: { refuse?: () => boolean } = {}) {
  let now = 1_700_000_000_000;
  const base = createFlowRunStore({ storage: createMemoryStorage(), now: () => now, unsettled: unsettledRun });
  const store: FlowRunStore = {
    ...base,
    save(run) {
      if (opts.refuse?.()) throw new Error("Storage quota exceeded");
      base.save(run);
    },
  };
  const group = members([1, 1]);
  const journal: GroupJournal = {
    members: group,
    request: groupRequest(cash(2n * WAD), [WAD, WAD]),
    entries: { [A]: { state: "pending" }, [B]: { state: "pending" } },
  };
  writeJournal(store, GROUP, journal);
  return {
    store,
    view: (sessionId: string) => subRunStore(store, GROUP, sessionId, () => now),
    age: (ms: number) => (now += ms),
    now: () => now,
    entry: (sessionId: string) => {
      const stored = readJournal(store, GROUP);
      return stored && stored !== "invalid" ? stored.snapshot.entries[sessionId] : undefined;
    },
  };
}

/** The group record `h` holds; throws when there is none. */
function stored(h: ReturnType<typeof harness>): StoredJournal {
  const record = readJournal(h.store, GROUP);
  if (!record || record === "invalid") throw new Error("no group record");
  return record;
}

const step = (stepId: string, outcome: StepOutcome): StepSummary => ({ stepId, label: stepId, outcome });
const pending = { status: "pending" } as const;
const confirmed = { status: "confirmed", hash: "0x01", blockNumber: 1n } as const;

const send: UnansweredSend = {
  owner: ctx().owner,
  nonce: 3,
  fromBlock: 1n,
  tx: { to: ctx().executor, data: "0x" },
  heldAt: 1,
};

function subRun(
  sessionId: string,
  steps: StepSummary[],
  snapshot: Partial<PredictSnapshot> = {},
): PersistedFlowRunInput<PredictSnapshot, PredictCtx> {
  return {
    flowId: `${GROUP}/${sessionId}`,
    adapterId: "predict-flow",
    snapshot: { options: [], ...snapshot } as unknown as PredictSnapshot,
    ctx: ctx(),
    steps,
    status: "running",
  };
}

describe("subRunStore writes (contract a)", () => {
  it("keeps a held send of one sub-run through a write of another sub-run and a write of the group", () => {
    const h = harness();
    h.view(A).save(subRun(A, [step(ids.deposit, pending)], { unanswered: { [ids.deposit]: send } }));
    h.view(B).save(subRun(B, [step(ids.deposit, pending)]));
    updateJournal(h.store, GROUP, (journal) => closeEntry(journal, B, { state: "idle" }));

    const a = h.view(A).load<PredictSnapshot, PredictCtx>(`${GROUP}/${A}`);
    expect(a?.snapshot.unanswered?.[ids.deposit]).toEqual(send);
    expect(h.entry(B)?.state).toBe("closed");
  });

  it("propagates a refused write of the store", () => {
    let refusing = false;
    const h = harness({ refuse: () => refusing });
    refusing = true;
    expect(() => h.view(A).save(subRun(A, [step(ids.deposit, pending)]))).toThrow("Storage quota exceeded");
    expect(h.entry(A)?.state).toBe("pending");
  });
});

describe("subRunStore expiry (contract b)", () => {
  it.each<[string, StepOutcome]>([
    ["a wallet prompt", { status: "awaiting-signature" }],
    ["a hash with no receipt", { status: "submitted", hash: "0x02" }],
  ])("keeps the group past 72h while an open entry has %s", (_, outcome) => {
    const h = harness();
    h.view(A).save(subRun(A, [step(ids.deposit, outcome)]));
    h.age(80 * HOUR);

    expect(readJournal(h.store, GROUP)).not.toBeNull();
    expect(h.view(A).load(`${GROUP}/${A}`)?.steps[0]?.outcome).toEqual(outcome);
  });

  it("keeps the group past 72h while an open entry holds a send with no answer read", () => {
    const h = harness();
    h.view(A).save(subRun(A, [step(ids.deposit, pending)], { unanswered: { [ids.deposit]: send } }));
    h.age(80 * HOUR);

    expect(stored(h).snapshot.unanswered).toEqual({ [A]: { [ids.deposit]: send } });
  });

  it("lets the whole record expire at 72h with nothing in flight, an empty held map included", () => {
    const h = harness();
    h.view(A).save(subRun(A, [step(ids.deposit, confirmed), step(ids.predict(1), pending)], { unanswered: {} }));
    h.age(73 * HOUR);

    expect(readJournal(h.store, GROUP)).toBeNull();
    expect(h.view(A).load(`${GROUP}/${A}`)).toBeNull();
    expect(() => h.view(A).save(subRun(A, [step(ids.deposit, confirmed)]))).toThrow(JournalWriteError);
  });

  it("refreshes the group's expiry on every sub-run write", () => {
    const h = harness();
    h.age(70 * HOUR);
    h.view(A).save(subRun(A, [step(ids.deposit, pending)]));
    h.age(70 * HOUR);

    expect(readJournal(h.store, GROUP)).not.toBeNull();
  });

  it("lets a closed entry's stale rows pin nothing", () => {
    const h = harness();
    h.view(A).save(
      subRun(A, [step(ids.deposit, { status: "submitted", hash: "0x02" })], { unanswered: { [ids.deposit]: send } }),
    );
    updateJournal(h.store, GROUP, (journal) => closeEntry(journal, A, { state: "idle" }));
    h.age(73 * HOUR);

    expect(readJournal(h.store, GROUP)).toBeNull();
  });
});

describe("subRunStore loads (contract c, g)", () => {
  it("loads only an open entry, with its own write time and the group's expiry", () => {
    const h = harness();
    expect(h.view(A).load(`${GROUP}/${A}`)).toBeNull();
    const written = h.now();
    h.view(A).save(subRun(A, [step(ids.deposit, pending)]));
    h.age(HOUR);
    h.view(B).save(subRun(B, [step(ids.deposit, pending)]));

    const loaded = h.view(A).load(`${GROUP}/${A}`)!;
    expect(loaded).toMatchObject({ flowId: `${GROUP}/${A}`, adapterId: "predict-flow", persistedAt: written });
    expect(loaded.expiresAt).toBe(stored(h).expiresAt);
    expect(h.view(A).load(`${GROUP}/${B}`)).toBeNull();
  });

  it("lists only its own open entry", () => {
    const h = harness();
    expect(h.view(A).list()).toEqual([]);
    h.view(A).save(subRun(A, [step(ids.deposit, pending)]));
    h.view(B).save(subRun(B, [step(ids.deposit, pending)]));

    expect(
      h
        .view(A)
        .list()
        .map((run) => run.flowId),
    ).toEqual([`${GROUP}/${A}`]);
    h.view(A).clear(`${GROUP}/${A}`);
    expect(h.view(A).list()).toEqual([]);
  });
});

describe("subRunStore clears (contract d, f)", () => {
  it("turns a completion clear into a settled tombstone, never into absent", () => {
    const h = harness();
    h.view(A).save(subRun(A, [step(ids.deposit, confirmed), step(ids.predict(1), confirmed)]));
    h.view(A).clear(`${GROUP}/${A}`);

    const entry = h.entry(A);
    expect(entry?.state).toBe("closed");
    expect(entry?.state === "closed" && endOf(entry, ids)).toEqual({ state: "settled", batches: 1 });
    expect(h.view(A).load(`${GROUP}/${A}`)).toBeNull();
  });

  it.each<[string, StepSummary[], string, boolean]>([
    [
      "a batch settled",
      [step(ids.deposit, confirmed), step(ids.predict(1), confirmed), step(ids.predict(2), pending)],
      "partial",
      true,
    ],
    ["only the deposit landed", [step(ids.deposit, confirmed), step(ids.predict(1), pending)], "idle", true],
    [
      "a skipped credits transfer",
      [step(ids.addCredits, { status: "skipped" }), step(ids.predict(1), pending)],
      "idle",
      true,
    ],
    ["nothing landed", [step(ids.deposit, pending), step(ids.predict(1), pending)], "idle", false],
  ])("refines a trash clear's tombstone from its steps when %s", (_, steps, state, wasFunded) => {
    const h = harness();
    h.view(A).save(subRun(A, steps));
    h.view(A).clear(`${GROUP}/${A}`);

    const entry = h.entry(A);
    expect(entry?.state === "closed" && endOf(entry, ids).state).toBe(state);
    expect(entry?.state === "closed" && funded(entry.steps, ids)).toBe(wasFunded);
  });

  it("refuses a write to a closed entry, and a clear of it changes nothing", () => {
    const h = harness();
    h.view(A).save(subRun(A, [step(ids.deposit, confirmed)]));
    h.view(A).clear(`${GROUP}/${A}`);
    const closed = h.entry(A);

    expect(() => h.view(A).save(subRun(A, [step(ids.deposit, pending)]))).toThrow(JournalWriteError);
    h.view(A).clear(`${GROUP}/${A}`);
    expect(h.entry(A)).toEqual(closed);
  });

  it("refuses a write once the group record is gone, and recreates nothing", () => {
    const h = harness();
    h.store.clear(GROUP);

    expect(() => h.view(A).save(subRun(A, [step(ids.deposit, pending)]))).toThrow(JournalWriteError);
    h.view(A).clear(`${GROUP}/${A}`);
    expect(readJournal(h.store, GROUP)).toBeNull();
  });

  it("refuses a group write once the record is gone", () => {
    const h = harness();
    h.store.clear(GROUP);

    expect(() => updateJournal(h.store, GROUP, (journal) => closeEntry(journal, A, { state: "idle" }))).toThrow(
      JournalWriteError,
    );
    expect(readJournal(h.store, GROUP)).toBeNull();
  });

  it("refuses a write under another flow id", () => {
    const h = harness();
    expect(() => h.view(A).save(subRun(B, [step(ids.deposit, pending)]))).toThrow(JournalWriteError);
  });
});

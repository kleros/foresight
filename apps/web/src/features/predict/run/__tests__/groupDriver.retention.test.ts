import { createFlowRunStore, createMemoryStorage, type FlowRunStore, type TxGateway } from "@foresight/tx-orchestrator";
import type { Hash } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isBatch, isDeposit, sessionsOf } from "./support/groupChain";
import {
  entryStates,
  GROUP_ID as HARNESS_ID,
  groupHarness,
  HOUR,
  nthBatchOf,
  splitsAt,
  toRest,
  type GroupHarness,
} from "./support/groupHarness";
import { fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";
import { readJournal } from "../groupJournal";
import { unsettledRun } from "../interrupted";

const GROUP_ID = "group-retention";
const drivers: GroupPredictDriver[] = [];

const harnesses: GroupHarness[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
  for (const h of harnesses.splice(0)) h.disposeAll();
});

function pendingSecondSession(optionCounts = [1, 1]) {
  const group = members(optionCounts);
  const chain = groupChain(group);
  let now = 1_700_000_000_000;
  let receiptAvailable = false;
  let refuseWrites = false;
  let pendingHash: Hash | undefined;
  const baseStore = createFlowRunStore({ storage: createMemoryStorage(), now: () => now, unsettled: unsettledRun });
  const store: FlowRunStore = {
    ...baseStore,
    save: (record) => {
      if (refuseWrites) throw new Error("Storage quota exceeded");
      baseStore.save(record);
    },
  };
  const getReceipt = vi.fn<TxGateway["getReceipt"]>((hash) =>
    hash === pendingHash && !receiptAvailable ? Promise.resolve(null) : chain.gateway.getReceipt(hash),
  );
  const gateway: TxGateway = {
    ...chain.gateway,
    sendTransaction: async (tx) => {
      const hash = await chain.gateway.sendTransaction(tx);
      if (sessionsOf(tx, group).includes("session-1")) pendingHash = hash;
      return hash;
    },
    waitForReceipt: (args) =>
      args.hash === pendingHash && !receiptAvailable ? new Promise(() => {}) : chain.gateway.waitForReceipt(args),
    getReceipt,
  };
  const request = groupRequest(cash(2n * WAD), [WAD, WAD]);
  const open = () => {
    const driver = createGroupPredictRun({
      gateway,
      reader: chain.reader,
      quoter: fakeQuoter(),
      groupId: GROUP_ID,
      store,
      members: () => group,
      request: () => request,
    });
    drivers.push(driver);
    return driver;
  };
  return {
    group,
    chain,
    store,
    open,
    getReceipt,
    pendingHash: () => pendingHash,
    age: () => (now += 73 * HOUR),
    revealReceipt: () => (receiptAvailable = true),
    refuseWrites: () => (refuseWrites = true),
  };
}

const submittedSteps = (store: FlowRunStore) => {
  const stored = readJournal(store, GROUP_ID);
  return stored && stored !== "invalid" ? stored.steps.filter(({ outcome }) => outcome.status === "submitted") : [];
};

describe("a group record with a hash in flight past its TTL", () => {
  it.each(["recover", "start"] as const)(
    "%s keeps the group while session B has a pending hash and reconciles without another send",
    async (action) => {
      const h = pendingSecondSession();
      const first = h.open();
      first.start();
      await vi.waitFor(() => {
        expect(first.getProgress().stage).toBe("confirming");
        expect(first.getProgress().subRuns[0]?.state).toBe("settled");
        expect(h.pendingHash()).toBeDefined();
      });
      first.dispose();
      h.age();

      expect(entryStates(h.store, GROUP_ID)).toEqual({ "session-0": "closed", "session-1": "open" });
      expect(submittedSteps(h.store)).toHaveLength(1);
      const sent = h.chain.sent.length;
      h.revealReceipt();
      const second = h.open();
      second[action]();
      await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
      expect(h.getReceipt).toHaveBeenCalledWith(h.pendingHash());
      expect(h.chain.sent).toHaveLength(sent);
      second.resume();
      await vi.waitFor(() => expect(second.getProgress().stage).toBe("complete"));

      expect(h.chain.sent).toHaveLength(sent);
      expect(h.chain.sent.filter(isDeposit)).toHaveLength(1);
      expect(h.chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, h.group))).toEqual([["session-0"], ["session-1"]]);
      expect(second.getProgress().subRuns.map(({ state }) => state)).toEqual(["settled", "settled"]);
      expect(h.store.list()).toEqual([]);
    },
  );

  it("keeps the recovered group once its pending receipt settles with more batches left", async () => {
    const h = pendingSecondSession([1, 10]);
    const first = h.open();
    first.start();
    await vi.waitFor(() => {
      expect(first.getProgress().stage).toBe("confirming");
      expect(first.getProgress().subRuns[0]?.state).toBe("settled");
      expect(h.pendingHash()).toBeDefined();
    });
    first.dispose();
    h.age();
    const sent = h.chain.sent.length;
    h.revealReceipt();

    const second = h.open();
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
    expect(h.store.load(GROUP_ID)).not.toBeNull();
    expect(submittedSteps(h.store)).toEqual([]);
    expect(h.chain.sent).toHaveLength(sent);
    second.dispose();

    const third = h.open();
    third.recover();
    await vi.waitFor(() => expect(third.getProgress().stage).toBe("review"));
    third.resume();
    await vi.waitFor(() => expect(third.getProgress().stage).toBe("complete"));

    expect(h.chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(h.chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, h.group))).toEqual([
      ["session-0"],
      ["session-1"],
      ["session-1"],
    ]);
    expect(h.store.list()).toEqual([]);
  });

  it("signs nothing more when the store refuses every write during recovery", async () => {
    const h = pendingSecondSession();
    const first = h.open();
    first.start();
    await vi.waitFor(() => {
      expect(first.getProgress().stage).toBe("confirming");
      expect(h.pendingHash()).toBeDefined();
    });
    first.dispose();
    h.age();
    const sent = h.chain.sent.length;
    h.revealReceipt();
    h.refuseWrites();

    const second = h.open();
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
    second.resume();
    await vi.waitFor(() => expect(second.getProgress().failure?.reason).toBe("storage"));

    expect(h.chain.sent).toHaveLength(sent);
    expect(entryStates(h.store, GROUP_ID)).toEqual({ "session-0": "closed", "session-1": "open" });
  });
});

describe("a group record with nothing in flight past its TTL (the default expiry)", () => {
  /** Session-1 has two batches; its first lands, splitting its whole share, and its second is rejected. */
  async function pausedInSessionOne() {
    const h = groupHarness({ moved: [1, 6, 1] });
    harnesses.push(h);
    let reject = true;
    const second = nthBatchOf(h, "session-1", 2);
    h.reject((tx) => reject && second(tx));
    const first = h.open();
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("rejected"));
    first.dispose();
    reject = false;
    expect(splitsAt(h, "session-1")).toHaveLength(1);
    expect(entryStates(h.store, HARNESS_ID)).toEqual({
      "session-0": "closed",
      "session-1": "open",
      "session-2": "pending",
    });
    return h;
  }

  /** Session-1 reads as gone right after session-0 settles, so the group stops with session-1's entry pending. */
  async function stoppedBeforeSessionOne() {
    const h = groupHarness({ moved: [1, 6, 1] });
    harnesses.push(h);
    h.onSend((tx) => {
      if (isBatch(tx) && sessionsOf(tx, h.group).includes("session-0")) h.readMembers(() => [h.live()[0]!]);
    });
    const first = h.open();
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("sessions-changed"));
    first.dispose();
    h.readMembers(() => h.live());
    expect(entryStates(h.store, HARNESS_ID)).toMatchObject({ "session-1": "pending" });
    return h;
  }

  it("lets a paused group expire whole at 72h, so recover signs nothing and nothing re-splits session-1", async () => {
    const h = await pausedInSessionOne();
    h.age(71 * HOUR);
    h.readMembers(() => {
      throw new Error("rpc hiccup");
    });
    const second = h.open();
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().failure?.reason).toBe("sessions-changed"));
    second.dispose();

    h.age(9 * HOUR);
    h.readMembers(() => h.live());
    expect(h.store.list()).toEqual([]);
    const third = h.open();
    third.recover();
    await toRest(third);

    expect(third.getProgress().stage).toBe("idle");
    expect(splitsAt(h, "session-1")).toHaveLength(1);
    expect(h.violations()).toEqual([]);
  });

  it("refreshes nothing on a review that is only looked at", async () => {
    const h = await pausedInSessionOne();
    h.age(71 * HOUR);
    const second = h.open();
    second.recover();
    await toRest(second);
    expect(second.getProgress().stage).toBe("review");
    second.dispose();

    h.age(2 * HOUR);
    expect(h.store.list()).toEqual([]);
  });

  it("keeps the record on from a resume, which writes, and finishes without splitting session-1 again", async () => {
    const h = await pausedInSessionOne();
    h.age(71 * HOUR);
    const second = h.open();
    second.recover();
    await toRest(second);
    second.resume();
    await toRest(second);

    expect(second.getProgress().stage).toBe("complete");
    expect(splitsAt(h, "session-1")).toHaveLength(1);
    expect(splitsAt(h, "session-2")).toHaveLength(1);
    expect(h.violations()).toEqual([]);
  });

  it.each([
    ["an open entry", "session-1 batch 2"],
    ["a pending entry", "none"],
  ] as const)("opens no wallet on a resume of %s once the record expired under the open review", async (_, at) => {
    const h = at === "none" ? await stoppedBeforeSessionOne() : await pausedInSessionOne();
    h.age(71 * HOUR);
    const review = h.open();
    review.recover();
    await toRest(review);
    expect(review.getProgress().stage).toBe("review");
    h.age(2 * HOUR);
    const signed = h.signed.length;
    review.resume();
    await toRest(review);

    expect(review.getProgress().failure?.reason).toBe("storage");
    expect(h.signed).toHaveLength(signed);
    expect(h.store.list()).toEqual([]);
  });

  it("plans from the form under a new start once the record has expired", async () => {
    const h = await pausedInSessionOne();
    h.age(80 * HOUR);
    const next = h.open();
    next.start();
    await toRest(next);

    expect(h.epochs).toHaveLength(2);
    expect(next.getProgress().subRuns.map(({ sessionId }) => sessionId)).toEqual([
      "session-0",
      "session-1",
      "session-2",
    ]);
    expect(h.violations()).toEqual([]);
  });
});

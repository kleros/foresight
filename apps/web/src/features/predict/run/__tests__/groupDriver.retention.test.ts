import { createFlowRunStore, createMemoryStorage, type FlowRunStore, type TxGateway } from "@foresight/tx-orchestrator";
import type { Hash } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isBatch, isDeposit, sessionsOf } from "./support/groupChain";
import { fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";
import { unsettledRun } from "../interrupted";

const GROUP_ID = "group-retention";
const HOUR = 60 * 60 * 1000;
const drivers: GroupPredictDriver[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function pendingSecondSession(optionCounts = [1, 1]) {
  const group = members(optionCounts);
  const chain = groupChain(group);
  let now = 1_700_000_000_000;
  let receiptAvailable = false;
  let refuseGroupWrites = false;
  let pendingHash: Hash | undefined;
  const baseStore = createFlowRunStore({ storage: createMemoryStorage(), now: () => now, unsettled: unsettledRun });
  const store: FlowRunStore = {
    ...baseStore,
    save: (record) => {
      if (refuseGroupWrites && record.flowId === GROUP_ID) throw new Error("Storage quota exceeded");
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
    refuseGroupWrites: () => (refuseGroupWrites = true),
  };
}

describe("group recovery after the record TTL", () => {
  it.each(["recover", "start"] as const)(
    "%s retains the group while session B has a pending hash and reconciles without another send",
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

      expect(h.store.load(GROUP_ID)).not.toBeNull();
      expect(h.store.list()).toHaveLength(2);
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

  it("keeps the recovered group after its pending child receipt settles with more batches left", async () => {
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
    expect(
      h.store
        .list()
        .flatMap(({ steps }) => steps)
        .some(({ outcome }) => outcome.status === "submitted"),
    ).toBe(false);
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

  it("preserves the group and pending child when refreshing the group before recovery fails", async () => {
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
    const records = h.store.list();
    const sent = h.chain.sent.length;
    h.refuseGroupWrites();

    const second = h.open();
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().failure?.reason).toBe("storage"));

    expect(h.store.list()).toEqual(records);
    expect(h.store.load(GROUP_ID)).not.toBeNull();
    expect(h.getReceipt).not.toHaveBeenCalled();
    expect(h.chain.sent).toHaveLength(sent);
  });

  it.each([
    ["recover", "missing"],
    ["start", "missing"],
    ["recover", "legacy-expired"],
    ["start", "legacy-expired"],
  ] as const)(
    "%s refuses a new group with a %s parent while its child still has a pending hash",
    async (action, parent) => {
      const h = pendingSecondSession();
      const first = h.open();
      first.start();
      await vi.waitFor(() => {
        expect(first.getProgress().stage).toBe("confirming");
        expect(first.getProgress().subRuns[0]?.state).toBe("settled");
        expect(h.pendingHash()).toBeDefined();
      });
      first.dispose();
      if (parent === "missing") h.store.clear(GROUP_ID);
      else {
        const { retainWhileUnsettled: _retention, ...legacy } = h.store.load(GROUP_ID)!;
        h.store.save(legacy);
      }
      h.age();
      const orphan = h.store.list()[0]!;
      const sent = h.chain.sent.length;

      const second = h.open();
      second.reset();
      second[action]();
      await vi.waitFor(() => expect(second.getProgress().failure?.reason).toBe("pending"));
      second.reset();
      second.start();

      expect(second.getProgress().stage).toBe("halted");
      expect(h.store.load(orphan.flowId)).toEqual(orphan);
      expect(h.store.load(GROUP_ID)).toBeNull();
      expect(h.chain.sent).toHaveLength(sent);
      expect(h.chain.sent.filter(isDeposit)).toHaveLength(1);
    },
  );
});

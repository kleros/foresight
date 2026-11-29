import { createViemTxGateway, decodeState, type FlowRunStorage, type ReceiptClient } from "@foresight/tx-orchestrator";
import type { Hash, TransactionReceipt } from "viem";
import { describe, expect, it, vi } from "vitest";

import type { SessionLookup } from "../../flow/types";
import type { GroupDeployDriver, GroupRecord } from "../groupDeploy";
import { freshWorld, groupParts, groupTab, placesOf, type SendAsk, type SendPlan } from "./support/groupChain";

const SETTLE = { timeout: 10_000 };
const TEST_TIMEOUT = 30_000;

const NEW_GROUP = ["key-b#0", "key-b#1", "key-b#2"];

const complete = (driver: GroupDeployDriver) =>
  vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"), SETTLE);

/** One driver, whose partition is whatever the draft splits into when it is read. */
function switchingParts() {
  let parts = groupParts("key-a");
  return { parts: () => parts, next: () => (parts = groupParts("key-b")) };
}

/** The first branch batch ever sent waits in the wallet, so the new group is mid-run when the old one answers. */
function firstBatchWaits(then: (ask: SendAsk) => SendPlan = () => "ok") {
  let batches = 0;
  return (ask: SendAsk): SendPlan => (ask.fn === "deploySessionChildBatch" && ++batches === 1 ? "hang" : then(ask));
}

/** The group key storage holds, once the late answers have had their turn. */
async function storedKey(storage: FlowRunStorage): Promise<string | undefined> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  const raw = storage.getItem(storage.keys()[0] ?? "");
  return raw === null ? undefined : decodeState<GroupRecord>(raw).parts[0]?.group.key;
}

const newGroupOnly = (places: string[]) => places.filter((p) => p.startsWith("key-b"));

describe("A group started after Start over", () => {
  it(
    "takes nothing from the discarded group's receipt watcher, replacement callback included",
    async () => {
      const world = freshWorld({ plan: firstBatchWaits() });
      type Watch = { onReplaced?: (r: { reason: "repriced"; transaction: { hash: Hash } }) => void; mine: () => void };
      let late: Watch | null = null;
      let watched = 0;
      const client = {
        getTransactionReceipt: async ({ hash }: { hash: Hash }) => world.chain.gateway.getReceipt(hash),
        getTransaction: async () => ({}),
        waitForTransactionReceipt: ({ hash, onReplaced }: { hash: Hash; onReplaced?: Watch["onReplaced"] }) => {
          watched += 1;
          const mined = world.chain.gateway.waitForReceipt({ hash });
          if (watched !== 1) return mined;
          // The discarded group's first decision market, still watched after the new group starts.
          return new Promise<TransactionReceipt>((resolve) => {
            late = { onReplaced, mine: () => void mined.then(resolve) };
          });
        },
      } as unknown as ReceiptClient;
      const gateway = createViemTxGateway({ client, sendTransaction: (tx) => world.chain.gateway.sendTransaction(tx) });
      const split = switchingParts();
      const driver = groupTab({ ...world, gateway, parts: split.parts });

      driver.start();
      await vi.waitFor(() => expect(late).not.toBeNull(), SETTLE);
      driver.reset();
      split.next();
      driver.start();
      await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(1), SETTLE);

      late!.onReplaced?.({ reason: "repriced", transaction: { hash: world.chain.sessions[0]!.hash } });
      late!.mine();
      expect(await storedKey(world.storage)).toBe("key-b");
      world.chain.approveOpen();
      await complete(driver);

      expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", ...NEW_GROUP]);
      expect(driver.getProgress().members.map((m) => m.state)).toEqual(["success", "success", "success"]);
    },
    TEST_TIMEOUT,
  );

  it(
    "takes nothing from the discarded group's wallet prompt, approved after the reset",
    async () => {
      let parents = 0;
      const world = freshWorld({
        plan: firstBatchWaits((ask) => (ask.fn === "openPhasedSession" && ++parents === 1 ? "hang" : "ok")),
      });
      const split = switchingParts();
      const driver = groupTab({ ...world, parts: split.parts });

      driver.start();
      await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(1), SETTLE);
      driver.reset();
      split.next();
      driver.start();
      await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(2), SETTLE);
      // The old prompt first, then the new group's waiting batch.
      world.chain.approveOpen();
      expect(await storedKey(world.storage)).toBe("key-b");
      world.chain.approveOpen();
      await complete(driver);

      expect(placesOf(world.chain, world.ipfs)).toEqual(["key-b#0", "key-a#0", "key-b#1", "key-b#2"]);
    },
    TEST_TIMEOUT,
  );

  it.each([
    ["fails", (late: { fail: () => void; answer: () => void }) => late.fail()],
    ["answers", (late: { fail: () => void; answer: () => void }) => late.answer()],
  ])(
    "takes nothing from the discarded group's lookup, which %s after the reset",
    async (_how, settleLate) => {
      let parents = 0;
      const world = freshWorld({
        plan: firstBatchWaits((ask) =>
          ask.fn === "openPhasedSession" && ++parents === 1 ? { lose: new Error("The request timed out.") } : "ok",
        ),
      });
      let late: { fail: () => void; answer: () => void } | null = null;
      let asked = 0;
      const findSession: SessionLookup = (query) => {
        asked += 1;
        if (asked !== 1) return world.chain.findSession(query);
        return new Promise((resolve, reject) => {
          late = {
            fail: () => reject(new Error("indexer down")),
            answer: () => void world.chain.findSession(query).then(resolve, reject),
          };
        });
      };
      const split = switchingParts();
      const driver = groupTab({ ...world, parts: split.parts, findSession });

      driver.start();
      await vi.waitFor(() => expect(driver.getProgress().halt?.kind).toBe("held"), SETTLE);
      driver.retry();
      await vi.waitFor(() => expect(late).not.toBeNull(), SETTLE);
      driver.reset();
      split.next();
      driver.start();
      await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(1), SETTLE);

      settleLate(late!);
      expect(await storedKey(world.storage)).toBe("key-b");
      world.chain.approveOpen();
      await complete(driver);

      expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", ...NEW_GROUP]);
      expect(newGroupOnly(placesOf(world.chain, world.ipfs))).toEqual(NEW_GROUP);
    },
    TEST_TIMEOUT,
  );
});

import type { SessionMetadataDocument } from "@foresight/session-metadata";
import {
  createMemoryStorage,
  decodeState,
  type FlowRunStorage,
  type PersistedFlowRun,
} from "@foresight/tx-orchestrator";
import { decodeFunctionData, type Hash, type TransactionReceipt } from "viem";
import { describe, expect, it, vi } from "vitest";

import type { GraphqlFetch } from "@/lib/graphql/batcher";

import { sessionFactoryAbi } from "@/config/contracts";

import {
  ctxOf,
  groupChain,
  groupDriver,
  OTHER_WALLET,
  outcomesOf,
  partition,
  SETTLE,
  sharedLock,
  sources,
  TEST_TIMEOUT,
} from "./support/groupHarness";
import { DEPLOYER } from "../../flow/__tests__/support/chainLogs";
import { NOW_MS } from "../../flow/__tests__/support/deployFixtures";
import { fakeIpfs } from "../../flow/__tests__/support/ipfs";
import type { GroupDeploySnapshot } from "../../flow/groupPlan";
import type { SessionDeployCtx, SessionLookup } from "../../flow/types";
import type { SplitPart } from "../../utils/splitDraft";
import { wrongWallet, type GroupDeployDriver } from "../groupDeploy";
import { createIndexerSessionLookup } from "../sessionLookup";

type Record = PersistedFlowRun<GroupDeploySnapshot, SessionDeployCtx>;

const HOUR_MS = 60 * 60 * 1000;

/** Storage that refuses every write from the first one `breaksAt` matches, until healed. */
function flakyStorage(breaksAt: (record: Record) => boolean) {
  const inner = createMemoryStorage();
  let broken = false;
  let healed = false;
  const storage: FlowRunStorage = {
    ...inner,
    setItem(key, value) {
      if (!healed && (broken || breaksAt(decodeState(value) as Record))) {
        broken = true;
        throw new Error("QuotaExceededError");
      }
      inner.setItem(key, value);
    },
  };
  return { storage, heal: () => void (healed = true), broken: () => broken };
}

const outcomeOf = (record: Record, stepId: string) => record.steps.find((s) => s.stepId === stepId)?.outcome.status;

/** Every published group document, counted by its key and place. */
function documentsByPlace(ipfs: ReturnType<typeof fakeIpfs>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of ipfs.stored.values()) {
    const group = typeof value === "object" ? (value as Partial<SessionMetadataDocument>).group : undefined;
    if (!group) continue;
    const place = `${group.key}#${group.index}`;
    counts.set(place, (counts.get(place) ?? 0) + 1);
  }
  return counts;
}

function expectThreeForThree(chain: ReturnType<typeof groupChain>, ipfs: ReturnType<typeof fakeIpfs>) {
  expect(chain.parents.map((p) => p.outcomes)).toEqual(partition("key-a").map(outcomesOf));
  expect([...documentsByPlace(ipfs).entries()].sort()).toEqual([
    ["key-a#0", 1],
    ["key-a#1", 1],
    ["key-a#2", 1],
  ]);
}

/** Waits for `stage` with no action left under way. */
const settle = (driver: GroupDeployDriver, stage: string) =>
  vi.waitFor(() => expect(driver.getProgress()).toMatchObject({ stage, busy: false }), SETTLE);

describe("A group whose storage refuses a write, reloaded", () => {
  it.each([
    {
      name: "the write of member 2's confirmed parent",
      breaksAt: (r: Record) => outcomeOf(r, "m1/parent") === "confirmed",
      held: undefined,
      lookup: true,
    },
    {
      name: "the write that folds in member 2's session id",
      breaksAt: (r: Record) => r.snapshot.members[1]?.sessionId !== undefined,
      held: undefined,
      lookup: true,
    },
    {
      // The receipt alone has to give the session id back.
      name: "the write that folds in member 2's session id, with no indexer",
      breaksAt: (r: Record) => r.snapshot.members[1]?.sessionId !== undefined,
      held: undefined,
      lookup: false,
    },
    {
      name: "every write from member 2's last batch's submitted write onward",
      breaksAt: (r: Record) => outcomeOf(r, "m1/children-2") === "submitted",
      held: "unknown" as const,
      lookup: true,
    },
  ])(
    "deploys three parents for three after $name",
    async ({ breaksAt, held, lookup }) => {
      const flaky = flakyStorage(breaksAt);
      const ipfs = fakeIpfs();
      const chain = groupChain();
      const findSession = lookup ? chain.lookup : undefined;
      const before = groupDriver({ gateway: chain.gateway(), storage: flaky.storage, ipfs, findSession });

      before.start();
      await settle(before, "halted");
      expect(flaky.broken()).toBe(true);
      expect(chain.parents).toHaveLength(2);
      before.dispose();
      flaky.heal();

      const after = groupDriver({ gateway: chain.gateway(), storage: flaky.storage, ipfs, findSession });
      after.start();
      if (held) {
        // A prompt that was open when the page went: held, and never continued unasked.
        await settle(after, "halted");
        expect(after.getProgress().held).toBe(held);
        expect(after.getProgress().failure?.message).toMatch(/Reject that prompt/);
        after.retry();
      }
      await settle(after, "complete");

      expectThreeForThree(chain, ipfs);
      expect(after.getProgress().members.map((m) => m.state)).toEqual(["success", "success", "success"]);
    },
    TEST_TIMEOUT,
  );
});

describe("Two tabs on one group", () => {
  it(
    "keeps a stale tab from continuing a group the other tab completed",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain();
      const lock = sharedLock();
      const a = groupDriver({ gateway: chain.gateway(), storage, ipfs, ownership: lock.tab("a") });
      const b = groupDriver({ gateway: chain.gateway(), storage, ipfs, ownership: lock.tab("b") });

      a.start();
      await settle(a, "complete");
      b.sync();
      b.start();
      await vi.waitFor(() => expect(b.getProgress().elsewhere).toBe(true), SETTLE);

      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );

  it(
    "keeps the second tab out while the first's failed start holds the claim, then lets the first retry",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain();
      const lock = sharedLock();
      let heroReady = false;
      const heroFirst = (part: SplitPart) => {
        if (!heroReady) throw new Error("Pick a hero image before deploying.");
        return sources(part);
      };
      const a = groupDriver({ gateway: chain.gateway(), storage, ipfs, sources: heroFirst, ownership: lock.tab("a") });
      const b = groupDriver({ gateway: chain.gateway(), storage, ipfs, sources: heroFirst, ownership: lock.tab("b") });

      a.start();
      await vi.waitFor(() => expect(a.getProgress().failure?.message).toMatch(/hero image/), SETTLE);
      expect(a.getProgress().members).toHaveLength(0);
      heroReady = true;

      b.start();
      await vi.waitFor(() => expect(b.getProgress().elsewhere).toBe(true), SETTLE);
      a.retry();
      await settle(a, "complete");

      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );

  it(
    "keeps the second tab from resuming while the first's prompt is open",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ holdParent: 2 });
      const lock = sharedLock();
      const a = groupDriver({ gateway: chain.gateway(), storage, ipfs, ownership: lock.tab("a") });
      const b = groupDriver({ gateway: chain.gateway(), storage, ipfs, ownership: lock.tab("b") });

      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      b.start();
      await vi.waitFor(() => expect(b.getProgress().elsewhere).toBe(true), SETTLE);
      b.retry();
      chain.approve();
      await settle(a, "complete");

      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );

  it(
    "holds a member whose prompt outlived its page, and continues it only when asked",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ holdParent: 2 });
      const lock = sharedLock();
      const a = groupDriver({ gateway: chain.gateway(), storage, ipfs, ownership: lock.tab("a") });

      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      // The page goes, and the browser lets go of its lock; the prompt stays open.
      a.dispose();
      lock.close("a");

      const b = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: chain.lookup,
        ownership: lock.tab("b"),
      });
      b.start();
      await settle(b, "halted");
      expect(b.getProgress().held).toBe("unknown");
      expect(b.getProgress().failure?.message).toMatch(/Reject that prompt in your wallet/);
      const sent = chain.sent();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(chain.sent()).toBe(sent);
      expect(b.getProgress().stage).toBe("halted");

      chain.refuse();
      b.retry();
      await settle(b, "complete");
      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );
});

describe("A held member whose hold cannot be written", () => {
  it(
    "is let go of unresumed, and held once the write goes through",
    async () => {
      const flaky = flakyStorage((r) => Boolean(r.snapshot.hold));
      const ipfs = fakeIpfs();
      const chain = groupChain({ holdParent: 2 });
      const lock = sharedLock();
      const a = groupDriver({ gateway: chain.gateway(), storage: flaky.storage, ipfs, ownership: lock.tab("a") });
      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      a.dispose();
      lock.close("a");
      chain.refuse();

      const b = groupDriver({
        gateway: chain.gateway(),
        storage: flaky.storage,
        ipfs,
        findSession: chain.lookup,
        ownership: lock.tab("b"),
      });
      const sent = chain.sent();
      b.start();
      await vi.waitFor(() => expect(b.getProgress().busy).toBe(false), SETTLE);
      expect(b.getProgress().failure).toMatchObject({ retryable: true, message: expect.stringMatching(/saved/) });
      expect(b.getProgress().held).toBeUndefined();
      expect(chain.sent()).toBe(sent);

      flaky.heal();
      b.retry();
      await settle(b, "halted");
      expect(b.getProgress().held).toBe("unknown");
      b.retry();
      await settle(b, "complete");
      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );
});

describe("A group left past the run's lifetime", () => {
  it(
    "resumes 73 hours after a confirmed member",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ refuse: (fn, ask) => fn === "openPhasedSession" && ask === 4 });
      let clock = NOW_MS;
      const before = groupDriver({ gateway: chain.gateway(), storage, ipfs, now: () => clock });
      before.start();
      await settle(before, "halted");
      expect(chain.parents).toHaveLength(1);
      before.dispose();

      clock += 73 * HOUR_MS;
      const after = groupDriver({ gateway: chain.gateway(), storage, ipfs, now: () => clock });
      expect(after.getProgress().members).toHaveLength(3);
      after.start();
      await settle(after, "complete");

      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );

  it(
    "still holds a member 73 hours on when nothing but the hold is stored",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ holdParent: 1 });
      const lock = sharedLock();
      let clock = NOW_MS;
      const a = groupDriver({ gateway: chain.gateway(), storage, ipfs, now: () => clock, ownership: lock.tab("a") });
      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      a.dispose();
      lock.close("a");
      chain.refuse();

      const b = groupDriver({ gateway: chain.gateway(), storage, ipfs, now: () => clock, ownership: lock.tab("b") });
      b.start();
      await settle(b, "halted");
      expect(b.getProgress().held).toBe("unknown");
      b.dispose();
      lock.close("b");

      clock += 73 * HOUR_MS;
      const c = groupDriver({ gateway: chain.gateway(), storage, ipfs, now: () => clock, ownership: lock.tab("c") });
      expect(c.getProgress()).toMatchObject({ stage: "halted", held: "unknown" });
      expect(c.getProgress().members).toHaveLength(3);
      // One Continue on the hold read from storage is enough.
      c.retry();
      await settle(c, "complete");

      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );
});

describe("A member whose transaction no node knows", () => {
  it(
    "is held after a reload, and continued once it lands without a second parent",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ dropParent: 2 });
      const before = groupDriver({ gateway: chain.gateway(), storage, ipfs, findSession: chain.lookup });
      before.start();
      await vi.waitFor(() => expect(chain.droppedOut()).toBe(true), SETTLE);
      before.dispose();

      const after = groupDriver({ gateway: chain.gateway(), storage, ipfs, findSession: chain.lookup });
      const sent = chain.sent();
      after.start();
      await settle(after, "halted");
      expect(after.getProgress().held).toBe("dropped");
      expect(chain.sent()).toBe(sent);
      expect(chain.parents).toHaveLength(1);

      chain.land();
      after.retry();
      await settle(after, "complete");
      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );
});

describe("A completed group", () => {
  it(
    "is gone from storage, so the next visit starts from the draft",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain();
      const first = groupDriver({ gateway: chain.gateway(), storage, ipfs });
      first.start();
      await settle(first, "complete");
      first.dispose();

      const next = groupDriver({ gateway: chain.gateway(), storage, ipfs });
      expect(next.getProgress()).toMatchObject({ stage: "idle", members: [] });
      expect(storage.keys()).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});

describe("A group whose wallet switches after member 2", () => {
  it(
    "refuses every send from the other wallet, then completes from the first",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain();
      let switched = false;
      let back = false;
      const ctx = () => {
        if (!switched && driver.getProgress().members[1]?.state === "success") switched = true;
        return ctxOf(switched && !back ? OTHER_WALLET : DEPLOYER);
      };
      const driver = groupDriver({ gateway: chain.gateway(), storage, ipfs, ctx });

      driver.start();
      await settle(driver, "halted");
      expect(driver.getProgress().failure).toMatchObject({
        retryable: true,
        message: wrongWallet(ctxOf()),
      });
      expect(chain.parents).toHaveLength(2);

      driver.retry();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(driver.getProgress().stage).toBe("halted");
      expect(chain.parents).toHaveLength(2);

      back = true;
      driver.retry();
      await settle(driver, "complete");

      expectThreeForThree(chain, ipfs);
      expect(chain.parents.every((p) => p.from === DEPLOYER)).toBe(true);
    },
    TEST_TIMEOUT,
  );
});

describe("A group let go of while its documents upload", () => {
  it.each(["dispose", "reset"] as const)(
    "signs nothing after a %s",
    async (action) => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain();
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const uploader = {
        ...ipfs.uploader,
        uploadJson: async (name: string, value: unknown) => {
          await gate;
          return ipfs.uploader.uploadJson(name, value);
        },
      };
      const driver = groupDriver({ gateway: chain.gateway(), storage, ipfs: { ...ipfs, uploader } });

      driver.start();
      await vi.waitFor(() => expect(driver.getProgress().preparing).toBe(true), SETTLE);
      driver[action]();
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(chain.sent()).toBe(0);
      expect(storage.keys()).toEqual([]);
      expect(driver.getProgress().members).toHaveLength(0);
    },
    TEST_TIMEOUT,
  );
});

/**
 * The real indexer lookup over the fake chain. Behind, one block under a head of 100, it answers
 * from the chain as it was when it fell behind. It starts behind an empty chain.
 */
function laggingIndexer(chain: ReturnType<typeof groupChain>) {
  let behind: SessionLookup | null = chain.frozenLookup();
  const fetch = (async (_document: unknown, variables?: { [key: string]: unknown }) => {
    const found = await (behind ?? chain.lookup)({
      deployer: variables?.deployer as `0x${string}`,
      metadataUri: String(variables?.metadataUri),
      since: 0,
    });
    return {
      Session: found
        ? [
            {
              sessionId: String(found.sessionId),
              parentMarket: found.parentMarket,
              transactionHash: "0x",
              children: found.childMarkets.map((child) => ({
                id: child.address,
                parentOutcomeIndex: String(child.outcomeIndex),
                transactionHash: "0x",
              })),
            },
          ]
        : [],
      chain_metadata: [{ latest_processed_block: behind ? 99 : 100, block_height: 100 }],
    };
  }) as GraphqlFetch;
  return {
    lookup: createIndexerSessionLookup(fetch, () => Promise.resolve(100n)),
    catchUp: () => void (behind = null),
    fallBehind: () => void (behind = chain.frozenLookup()),
  };
}

describe("A held member whose session landed while the indexer is one block behind", () => {
  it(
    "stays held until the indexer can answer, then deploys three parents for three",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ holdParent: 3 });
      const indexer = laggingIndexer(chain);
      const lock = sharedLock();
      const a = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: indexer.lookup,
        ownership: lock.tab("a"),
      });
      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      a.dispose();
      lock.close("a");
      // Approved after the page went: on chain, with no hash saved.
      chain.approve();
      expect(chain.parents).toHaveLength(3);

      const b = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: indexer.lookup,
        ownership: lock.tab("b"),
      });
      b.start();
      await settle(b, "halted");
      expect(b.getProgress().held).toBe("unknown");

      const sent = chain.sent();
      b.retry();
      await settle(b, "halted");
      expect(b.getProgress().held).toBe("unknown");
      expect(b.getProgress().failure).toMatchObject({
        retryable: true,
        message: expect.stringMatching(/1 blocks behind/),
      });
      expect(chain.sent()).toBe(sent);
      expect(chain.parents).toHaveLength(3);

      indexer.catchUp();
      b.retry();
      await settle(b, "complete");
      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );
});

describe("A receipt read for a group that Start over discarded", () => {
  it(
    "is never written into the group deployed after it",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      // The fourth decision market is the new group's first.
      const chain = groupChain({ holdParent: 4 });
      const inner = chain.gateway();
      let parentsSent = 0;
      let third: Hash | undefined;
      let watcherDown = true;
      let readStarted = false;
      let releaseRead: () => void = () => {};
      const readGate = new Promise<void>((resolve) => (releaseRead = resolve));
      let gateReads = false;
      const gateway: typeof inner = {
        ...inner,
        async sendTransaction(tx, opts) {
          const call = decodeFunctionData({ abi: sessionFactoryAbi, data: tx.data ?? "0x" });
          const hash = await inner.sendTransaction(tx, opts);
          if (call.functionName === "openPhasedSession" && ++parentsSent === 3) third = hash;
          return hash;
        },
        waitForReceipt: (args) =>
          watcherDown && args.hash === third ? Promise.reject(new Error("fetch failed")) : inner.waitForReceipt(args),
        async getReceipt(hash): Promise<TransactionReceipt | null> {
          if (gateReads && hash === third) {
            readStarted = true;
            await readGate;
          }
          return inner.getReceipt(hash);
        },
      };
      let key = "key-a";
      const groupPartition = () => partition(key);

      const before = groupDriver({ gateway, storage, ipfs, partition: groupPartition });
      before.start();
      await settle(before, "halted");
      expect(chain.parents).toHaveLength(3);
      before.dispose();
      watcherDown = false;
      gateReads = true;

      const after = groupDriver({ gateway, storage, ipfs, partition: groupPartition });
      after.start();
      await vi.waitFor(() => expect(readStarted).toBe(true), SETTLE);
      after.reset();
      await vi.waitFor(
        () => expect(after.getProgress()).toMatchObject({ stage: "idle", members: [], busy: false }),
        SETTLE,
      );

      key = "key-b";
      after.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      releaseRead();
      await new Promise((resolve) => setTimeout(resolve, 50));
      chain.approve();
      await settle(after, "complete");

      expect(chain.parents).toHaveLength(6);
      const old = new Set(chain.parents.slice(0, 3).map((p) => p.metadataUri));
      expect(chain.parents.slice(3).every((p) => !old.has(p.metadataUri))).toBe(true);
      // Seven for the old group's parents and batches, nine for the new group's.
      expect(chain.sent()).toBe(16);
    },
    TEST_TIMEOUT,
  );
});

const TIMED_OUT = new Error("The request timed out.");
const INTERNAL_RPC = Object.assign(new Error("Internal JSON-RPC error."), { code: -32603 });
const UNCLASSIFIED = new Error("Something went wrong in the wallet.");
const NO_FUNDS = Object.assign(
  new Error("The total cost (gas * gas fee + value) of executing this transaction exceeds the balance of the account."),
  { name: "InsufficientFundsError" },
);

describe("A member whose send fails after the wallet broadcast it, with the indexer one block behind", () => {
  it.each([
    { name: "a timeout, continued in the same tab", error: TIMED_OUT, reload: false },
    { name: "an internal RPC error, continued after a reload", error: INTERNAL_RPC, reload: true },
    { name: "an unclassified error, continued in the same tab", error: UNCLASSIFIED, reload: false },
    { name: "an unclassified error, continued after a reload", error: UNCLASSIFIED, reload: true },
  ])(
    "is held until the indexer catches up, then deploys three parents for three: $name",
    async ({ error, reload }) => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ fail: { call: "openPhasedSession", at: 3, error, broadcast: true } });
      const indexer = laggingIndexer(chain);
      let driver = groupDriver({ gateway: chain.gateway(), storage, ipfs, findSession: indexer.lookup });

      driver.start();
      await settle(driver, "halted");
      expect(chain.parents).toHaveLength(3);
      expect(driver.getProgress()).toMatchObject({ held: "uncertain", failure: { retryable: true } });
      expect(driver.getProgress().failure?.message).toContain(error.message);

      if (reload) {
        driver.dispose();
        driver = groupDriver({ gateway: chain.gateway(), storage, ipfs, findSession: indexer.lookup });
        expect(driver.getProgress()).toMatchObject({ stage: "halted", held: "uncertain" });
      }

      const sent = chain.sent();
      driver.retry();
      await settle(driver, "halted");
      expect(driver.getProgress()).toMatchObject({
        held: "uncertain",
        failure: { retryable: true, message: expect.stringMatching(/1 blocks behind/) },
      });
      expect(chain.sent()).toBe(sent);

      indexer.catchUp();
      driver.retry();
      await settle(driver, "complete");
      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );
});

const NO_FUNDS_AT_3 = { fail: { call: "openPhasedSession" as const, at: 3, error: NO_FUNDS, broadcast: false } };
const REVERT_AT_3 = { revert: { call: "openPhasedSession" as const, at: 3 } };

describe("A group whose third member fails for good after two landed", () => {
  it.each([
    { name: "a send refused for funds, in the same tab", chain: NO_FUNDS_AT_3, reload: undefined },
    { name: "a send refused for funds, pressed after a reload", chain: NO_FUNDS_AT_3, reload: "press" as const },
    { name: "a send refused for funds, reopened after a reload", chain: NO_FUNDS_AT_3, reload: "start" as const },
    { name: "a reverted decision market, in the same tab", chain: REVERT_AT_3, reload: undefined },
    { name: "a reverted decision market, pressed after a reload", chain: REVERT_AT_3, reload: "press" as const },
    { name: "a reverted decision market, reopened after a reload", chain: REVERT_AT_3, reload: "start" as const },
  ])(
    "offers Try again and deploys only the third on one press: $name",
    async ({ chain: failing, reload }) => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain(failing);
      let driver = groupDriver({ gateway: chain.gateway(), storage, ipfs, findSession: chain.lookup });

      driver.start();
      await settle(driver, "halted");
      expect(chain.parents).toHaveLength(2);
      expect(driver.getProgress().failure?.retryable).toBe(true);
      expect(driver.getProgress().members.map((m) => m.state)).toEqual(["success", "success", "error"]);

      if (reload) {
        driver.dispose();
        driver = groupDriver({ gateway: chain.gateway(), storage, ipfs, findSession: chain.lookup });
        expect(driver.getProgress()).toMatchObject({ stage: "halted", failure: { retryable: true } });
      }
      if (reload === "start") {
        // Reopening the stored group shows its stop and signs nothing until asked.
        const sent = chain.sent();
        driver.start();
        await settle(driver, "halted");
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(chain.sent()).toBe(sent);
        expect(driver.getProgress().failure?.retryable).toBe(true);
      }

      driver.retry();
      await settle(driver, "complete");
      expectThreeForThree(chain, ipfs);
    },
    TEST_TIMEOUT,
  );
});

describe("A held branch batch whose transaction landed while the indexer is one block behind", () => {
  it(
    "stays held until the indexer can answer, then sends no batch twice",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      // Member 3's first batch is the fifth.
      const chain = groupChain({ holdBatch: 5 });
      const indexer = laggingIndexer(chain);
      indexer.catchUp();
      const lock = sharedLock();
      const a = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: indexer.lookup,
        ownership: lock.tab("a"),
      });
      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      indexer.fallBehind();
      a.dispose();
      lock.close("a");
      // Approved after the page went: on chain, with no hash saved.
      chain.approve();
      expect(chain.batchSends()).toBe(5);

      const b = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: indexer.lookup,
        ownership: lock.tab("b"),
      });
      b.start();
      await settle(b, "halted");
      expect(b.getProgress().held).toBe("unknown");

      b.retry();
      await settle(b, "halted");
      expect(b.getProgress()).toMatchObject({
        held: "unknown",
        failure: { retryable: true, message: expect.stringMatching(/1 blocks behind/) },
      });
      expect(chain.batchSends()).toBe(5);

      indexer.catchUp();
      b.retry();
      await settle(b, "complete");
      expectThreeForThree(chain, ipfs);
      expect(chain.batchSends()).toBe(6);
    },
    TEST_TIMEOUT,
  );
});

/** Where each decision market sits, read off its document. */
function parentPlaces(chain: ReturnType<typeof groupChain>, ipfs: ReturnType<typeof fakeIpfs>): string[] {
  return chain.parents.map((parent) => {
    const group = (ipfs.stored.get(parent.metadataUri) as Partial<SessionMetadataDocument> | undefined)?.group;
    return `${group?.key}#${group?.index}`;
  });
}

/** The first lookup stays open until `fail`; every later one asks the chain. */
function firstLookupOpen(chain: ReturnType<typeof groupChain>) {
  let fail: (error: Error) => void = () => {};
  let asked = false;
  const lookup: SessionLookup = (query) => {
    if (asked) return chain.lookup(query);
    asked = true;
    return new Promise((_, reject) => (fail = reject));
  };
  return { lookup, asked: () => asked, fail: (error: Error) => fail(error) };
}

describe("A lookup begun for a group that Start over discarded", () => {
  it(
    "keeps the next group's broadcast decision market when it fails, so a reload deploys three for three",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      // The new group's first decision market is handed out unmined, so its step waits on the hash.
      const chain = groupChain({ dropParent: 1 });
      const open = firstLookupOpen(chain);
      let key = "key-a";
      const before = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: open.lookup,
        partition: () => partition(key),
      });
      before.start();
      await vi.waitFor(() => expect(open.asked()).toBe(true), SETTLE);
      before.reset();
      await vi.waitFor(
        () => expect(before.getProgress()).toMatchObject({ stage: "idle", members: [], busy: false }),
        SETTLE,
      );

      key = "key-b";
      before.start();
      await vi.waitFor(() => expect(chain.droppedOut()).toBe(true), SETTLE);
      open.fail(new Error("fetch failed"));
      await new Promise((resolve) => setTimeout(resolve, 50));
      before.dispose();

      const after = groupDriver({ gateway: chain.gateway(), storage, ipfs, findSession: chain.lookup });
      after.start();
      await settle(after, "halted");
      expect(after.getProgress().held).toBe("dropped");
      expect(chain.parents).toHaveLength(0);

      chain.land();
      after.retry();
      await settle(after, "complete");
      expect(parentPlaces(chain, ipfs)).toEqual(["key-b#0", "key-b#1", "key-b#2"]);
    },
    TEST_TIMEOUT,
  );

  it(
    "leaves the next group complete and out of storage when it fails after that group finished",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain();
      const open = firstLookupOpen(chain);
      let key = "key-a";
      const driver = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: open.lookup,
        partition: () => partition(key),
      });
      driver.start();
      await vi.waitFor(() => expect(open.asked()).toBe(true), SETTLE);
      driver.reset();
      await vi.waitFor(
        () => expect(driver.getProgress()).toMatchObject({ stage: "idle", members: [], busy: false }),
        SETTLE,
      );

      key = "key-b";
      driver.start();
      await settle(driver, "complete");
      open.fail(new Error("fetch failed"));
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(driver.getProgress().stage).toBe("complete");
      expect(storage.keys()).toEqual([]);
      expect(parentPlaces(chain, ipfs)).toEqual(["key-b#0", "key-b#1", "key-b#2"]);
    },
    TEST_TIMEOUT,
  );
});

describe("A send from a group that Start over discarded", () => {
  it(
    "never holds the group deployed after it when it fails",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = groupChain({ holdParent: 1 });
      let key = "key-a";
      const driver = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        findSession: chain.lookup,
        partition: () => partition(key),
      });
      driver.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      driver.reset();
      await vi.waitFor(
        () => expect(driver.getProgress()).toMatchObject({ stage: "idle", members: [], busy: false }),
        SETTLE,
      );

      key = "key-b";
      driver.start();
      await settle(driver, "complete");
      chain.failPrompt(TIMED_OUT);
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(driver.getProgress()).toMatchObject({ stage: "complete", held: undefined, failure: undefined });
      expect(storage.keys()).toEqual([]);
      expect(parentPlaces(chain, ipfs)).toEqual(["key-b#0", "key-b#1", "key-b#2"]);
    },
    TEST_TIMEOUT,
  );
});

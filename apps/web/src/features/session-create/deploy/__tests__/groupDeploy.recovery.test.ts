import { createMemoryStorage, type FlowRunStorage } from "@foresight/tx-orchestrator";
import { describe, expect, it, vi } from "vitest";

import { NOW_MS } from "../../flow/__tests__/support/deployFixtures";
import { STEP_ID } from "../../flow/plan";
import type { GroupDeployDriver } from "../groupDeploy";
import { CTX, freshWorld, groupParts, groupTab, placesOf, type SendAsk, type SendPlan } from "./support/groupChain";

const SETTLE = { timeout: 10_000 };
const TEST_TIMEOUT = 30_000;

const ALL_THREE = ["key-a#0", "key-a#1", "key-a#2"];

const stageOf = (driver: GroupDeployDriver) => driver.getProgress().stage;
const settled = (driver: GroupDeployDriver) =>
  vi.waitFor(() => expect(["halted", "complete"]).toContain(stageOf(driver)), SETTLE);

/** Member 3's decision market, whichever attempt at it. */
const thirdParent = (ask: SendAsk) => ask.fn === "openPhasedSession" && ask.parentN === 3;

function onThirdParent(plan: SendPlan) {
  let used = false;
  return (ask: SendAsk): SendPlan => {
    if (used || !thirdParent(ask)) return "ok";
    used = true;
    return plan;
  };
}

const RPC_REJECTED = Object.assign(new Error("Request rejected by upstream RPC."), { code: -32603 });
const TIMED_OUT = Object.assign(new Error("The request timed out."), { name: "TimeoutError" });
const INSUFFICIENT = Object.assign(
  new Error("The total cost (gas * gas fee + value) of executing this transaction exceeds the balance of the account."),
  { name: "InsufficientFundsError" },
);

describe("A member whose send may have gone out", () => {
  it(
    "is held when the wallet's error does not say it was declined, and a reload behind the indexer keeps it held",
    async () => {
      const world = freshWorld({ plan: onThirdParent({ lose: RPC_REJECTED }), lag: 1 });
      const parts = groupParts("key-a");
      const before = groupTab({ ...world, parts: () => parts });

      before.start();
      await settled(before);
      expect(before.getProgress().halt?.kind).toBe("held");
      before.dispose();

      const after = groupTab({ ...world, parts: () => groupParts("key-b") });
      after.start();
      await settled(after);

      expect(after.getProgress().halt?.kind).toBe("held");
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);

      after.retry();
      await vi.waitFor(() => expect(stageOf(after)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );

  it.each([
    ["a timeout", TIMED_OUT],
    ["an internal RPC error", Object.assign(new Error("Internal JSON-RPC error."), { code: -32603 })],
    ["insufficient funds", INSUFFICIENT],
  ])(
    "is held after %s thrown past a broadcast, and Continue finds the session rather than signing it again",
    async (_what, error) => {
      const world = freshWorld({ plan: onThirdParent({ lose: error }), lag: 2 });
      const driver = groupTab({ ...world, parts: () => groupParts("key-a") });

      driver.start();
      await settled(driver);
      expect(driver.getProgress().halt?.kind).toBe("held");

      driver.retry();
      await vi.waitFor(() => expect(stageOf(driver)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );

  it(
    "is signed again on Continue once the indexer, caught up to the press, has no session for it",
    async () => {
      const world = freshWorld({ plan: onThirdParent({ refuse: INSUFFICIENT }), lag: 2 });
      const driver = groupTab({ ...world, parts: () => groupParts("key-a") });

      driver.start();
      await settled(driver);
      expect(driver.getProgress().halt?.kind).toBe("held");
      expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", "key-a#1"]);

      driver.retry();
      await vi.waitFor(() => expect(stageOf(driver)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );

  it(
    "is held after a reload when the page closed with its wallet prompt open, and the prompt was approved later",
    async () => {
      const world = freshWorld({ plan: onThirdParent("hang"), lag: 1 });
      const before = groupTab({ ...world, parts: () => groupParts("key-a") });

      before.start();
      await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(1), SETTLE);
      before.dispose();
      world.chain.approveOpen();

      const after = groupTab({ ...world, parts: () => groupParts("key-b") });
      expect(after.getProgress().halt?.kind).toBe("held");
      after.start();
      await settled(after);
      expect(after.getProgress().halt?.kind).toBe("held");

      after.retry();
      await vi.waitFor(() => expect(stageOf(after)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );

  it(
    "stays held through another start: only Continue releases it",
    async () => {
      const world = freshWorld({ plan: onThirdParent({ lose: TIMED_OUT }) });
      const driver = groupTab({ ...world, parts: () => groupParts("key-a"), indexer: false });

      driver.start();
      await settled(driver);
      driver.start();
      await settled(driver);
      expect(driver.getProgress().halt?.kind).toBe("held");
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );
});

describe("A held branch batch", () => {
  it(
    "is found on Continue rather than signed again, when the page closed with its prompt open",
    async () => {
      let batches = 0;
      const world = freshWorld({
        plan: (ask) => (ask.fn === "deploySessionChildBatch" && ++batches === 3 ? "hang" : "ok"),
        lag: 1,
      });
      const before = groupTab({ ...world, parts: () => groupParts("key-a") });

      before.start();
      await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(1), SETTLE);
      before.dispose();
      world.chain.approveOpen();

      const after = groupTab({ ...world, parts: () => groupParts("key-a") });
      after.retry();
      await vi.waitFor(() => expect(stageOf(after)).toBe("complete"), SETTLE);

      expect(world.chain.sendLog.filter((fn) => fn === "deploySessionChildBatch")).toHaveLength(6);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );

  it(
    "that reverts because its branches exist is held rather than fatal, and Continue after a reload finds them",
    async () => {
      let batches = 0;
      const world = freshWorld({
        plan: (ask) => (ask.fn === "deploySessionChildBatch" && ++batches === 1 ? { lose: TIMED_OUT } : "ok"),
      });
      const before = groupTab({ ...world, parts: () => groupParts("key-a"), indexer: false });

      before.start();
      await settled(before);
      expect(before.getProgress().halt?.kind).toBe("held");

      // With no indexer to ask, Continue signs again, and the factory reverts the repeat.
      before.retry();
      await settled(before);
      expect(before.getProgress().halt?.kind).toBe("held");
      expect(before.getProgress().failure?.retryable).toBe(true);
      before.dispose();

      const after = groupTab({ ...world, parts: () => groupParts("key-a") });
      after.retry();
      await vi.waitFor(() => expect(stageOf(after)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );
});

describe("A stored member with a hash", () => {
  it(
    "is held, not signed again, when the node no longer knows its transaction",
    async () => {
      const storage = createMemoryStorage();
      const world = { ...freshWorld({ plan: onThirdParent("decline") }), storage };
      const before = groupTab({ ...world, parts: () => groupParts("key-a") });
      before.start();
      await settled(before);
      before.dispose();

      // A hash no node has seen, as a dropped transaction leaves.
      const key = storage.keys()[0]!;
      const stored = storage.getItem(key)!;
      storage.setItem(
        key,
        stored.replace(
          `"steps":{}`,
          `"steps":{"${STEP_ID.parent}":{"status":"submitted","hash":"0x${"ab".repeat(32)}"}}`,
        ),
      );

      const after = groupTab({ ...world, parts: () => groupParts("key-a"), indexer: false });
      after.start();
      await settled(after);

      expect(after.getProgress().halt?.kind).toBe("held");
      expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", "key-a#1"]);
    },
    TEST_TIMEOUT,
  );
});

describe("A group that cannot save", () => {
  it(
    "opens no wallet prompt it could not record first, and a reload resumes exactly the missing members",
    async () => {
      const backing = createMemoryStorage();
      let failing = false;
      const storage: FlowRunStorage = {
        ...backing,
        setItem: (key, value) => {
          if (failing) throw new Error("QuotaExceededError");
          backing.setItem(key, value);
        },
      };
      let confirmed = 0;
      const world = freshWorld();
      const gateway = {
        ...world.chain.gateway,
        waitForReceipt: async (args: Parameters<typeof world.chain.gateway.waitForReceipt>[0]) => {
          const receipt = await world.chain.gateway.waitForReceipt(args);
          // Member 2's last batch confirms, and every write from here on fails.
          if (++confirmed === 6) failing = true;
          return receipt;
        },
      };
      const before = groupTab({ ...world, storage, gateway, parts: () => groupParts("key-a") });

      before.start();
      await settled(before);
      expect(before.getProgress().failure?.message).toMatch(/could not save/);
      expect(world.chain.openPrompts()).toBe(0);
      expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", "key-a#1"]);
      before.dispose();

      failing = false;
      const after = groupTab({ ...world, storage, parts: () => groupParts("key-b") });
      after.start();
      await vi.waitFor(() => expect(stageOf(after)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );
});

describe("A group whose third member closes before it is signed", () => {
  const stopped = async (reload: boolean) => {
    let clock = NOW_MS;
    const world = freshWorld({ plan: onThirdParent("decline") });
    let driver = groupTab({ ...world, now: () => clock, parts: () => groupParts("key-a") });
    driver.start();
    await settled(driver);

    clock = Date.UTC(2099, 8, 20, 12) + 1_000;
    if (reload) {
      driver.dispose();
      driver = groupTab({ ...world, now: () => clock, parts: () => groupParts("key-a") });
      driver.start();
    } else {
      driver.retry();
    }
    await settled(driver);
    return { driver, places: placesOf(world.chain, world.ipfs) };
  };

  it.each([
    ["a retry in the same tab", false],
    ["a reload", true],
  ])(
    "is refused on %s, past its opening time",
    async (_how, reload) => {
      const { driver, places } = await stopped(reload);
      expect(stageOf(driver)).toBe("halted");
      expect(driver.getProgress().failure?.message).toMatch(/already closed/);
      expect(places).toEqual(["key-a#0", "key-a#1"]);
    },
    TEST_TIMEOUT,
  );
});

describe("A held member whose opening time passes before Continue", () => {
  const AFTER_OPENING = Date.UTC(2099, 8, 20, 12) + 1_000;

  it(
    "is adopted when its session landed in time",
    async () => {
      let clock = NOW_MS;
      const world = freshWorld({ plan: onThirdParent({ lose: TIMED_OUT }), lag: 1 });
      const driver = groupTab({ ...world, now: () => clock, parts: () => groupParts("key-a") });
      driver.start();
      await settled(driver);
      expect(driver.getProgress().halt?.kind).toBe("held");

      clock = AFTER_OPENING;
      driver.retry();
      await vi.waitFor(() => expect(stageOf(driver)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );

  it(
    "is refused as closed when no session landed",
    async () => {
      let clock = NOW_MS;
      const world = freshWorld({ plan: onThirdParent({ refuse: TIMED_OUT }) });
      const driver = groupTab({ ...world, now: () => clock, parts: () => groupParts("key-a") });
      driver.start();
      await settled(driver);
      expect(driver.getProgress().halt?.kind).toBe("held");

      clock = AFTER_OPENING;
      driver.retry();
      await settled(driver);
      expect(driver.getProgress().failure?.message).toMatch(/already closed/);
      expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", "key-a#1"]);
    },
    TEST_TIMEOUT,
  );
});

describe("A group whose wallet changes part way", () => {
  it(
    "signs nothing from another wallet, and continues once the first is back",
    async () => {
      let wallet = CTX;
      let parents = 0;
      const world = freshWorld({
        plan: (ask) => {
          if (ask.fn === "openPhasedSession" && ++parents === 2) {
            wallet = { ...CTX, deployer: "0x000000000000000000000000000000000000dEaD" };
          }
          return "ok";
        },
      });
      const driver = groupTab({ ...world, ctx: () => wallet, parts: () => groupParts("key-a") });

      driver.start();
      await settled(driver);
      expect(driver.getProgress().failure?.message).toMatch(/Switch back/);
      const sendsBefore = world.chain.sends();

      driver.retry();
      await settled(driver);
      expect(world.chain.sends()).toBe(sendsBefore);

      wallet = CTX;
      driver.retry();
      await vi.waitFor(() => expect(stageOf(driver)).toBe("complete"), SETTLE);
      expect(placesOf(world.chain, world.ipfs)).toEqual(ALL_THREE);
    },
    TEST_TIMEOUT,
  );
});

describe("A partial group's Start over note", () => {
  it(
    "says something is on chain once a member's decision market confirmed, though no member completed",
    async () => {
      const world = freshWorld({ plan: (ask) => (ask.fn === "deploySessionChildBatch" ? "decline" : "ok") });
      const driver = groupTab({ ...world, parts: () => groupParts("key-a") });

      driver.start();
      await settled(driver);

      const progress = driver.getProgress();
      expect(progress.members.every((m) => m.state !== "success")).toBe(true);
      expect(progress.sent).toBe(true);
      expect(progress.opened).toBe(1);
    },
    TEST_TIMEOUT,
  );

  it(
    "keeps saying something may be on chain after an unsure send is signed again and that is declined",
    async () => {
      let parents = 0;
      const world = freshWorld({
        plan: (ask) => {
          if (ask.fn !== "openPhasedSession") return "ok";
          parents += 1;
          return parents === 1 ? { refuse: TIMED_OUT } : "decline";
        },
      });
      const driver = groupTab({ ...world, parts: () => groupParts("key-a") });

      driver.start();
      await settled(driver);
      expect(driver.getProgress().halt?.kind).toBe("held");
      driver.retry();
      await settled(driver);

      expect(driver.getProgress().halt?.kind).toBe("held");
      expect(driver.getProgress().halt?.message).toMatch(/may already be on chain/);
      expect(driver.getProgress().opened).toBe(0);
      expect(driver.getProgress().sent).toBe(true);
    },
    TEST_TIMEOUT,
  );

  it(
    "says nothing is on chain when every prompt so far was declined",
    async () => {
      const world = freshWorld({ plan: () => "decline" });
      const driver = groupTab({ ...world, parts: () => groupParts("key-a") });

      driver.start();
      await settled(driver);

      expect(driver.getProgress().sent).toBe(false);
    },
    TEST_TIMEOUT,
  );
});

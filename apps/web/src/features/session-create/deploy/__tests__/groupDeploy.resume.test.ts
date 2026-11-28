import { createMemoryStorage, type FlowRunStorage } from "@foresight/tx-orchestrator";
import { describe, expect, it, vi } from "vitest";

import {
  ctxOf,
  FLOW_ID,
  groupChain,
  groupDriver,
  OTHER_WALLET,
  outcomesOf,
  partition,
  RECORD_KEY,
  SETTLE,
  TEST_TIMEOUT,
} from "./support/groupHarness";
import { NOW_MS } from "../../flow/__tests__/support/deployFixtures";
import { fakeIpfs } from "../../flow/__tests__/support/ipfs";
import { CLAIM_MS } from "../groupClaim";

const frozen = partition("key-a");
const everyMember = frozen.map(outcomesOf);

const stageOf = (driver: { getProgress(): { stage: string } }) => driver.getProgress().stage;

describe("A second tab on a group whose wallet prompt is open", () => {
  it(
    "signs nothing while the first tab's prompt is open, and follows it to completion",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ holdParent: 3 });
      const a = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup });

      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);

      const b = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup });
      b.start();
      await vi.waitFor(() => expect(stageOf(b)).toBe("halted"), SETTLE);
      expect(b.getProgress().failure?.message).toMatch(/another tab/i);
      b.retry();
      expect(chain.parents).toHaveLength(2);

      chain.approve();
      await vi.waitFor(() => expect(stageOf(a)).toBe("complete"), SETTLE);
      await vi.waitFor(() => expect(stageOf(b)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
      a.dispose();
      b.dispose();
    },
    TEST_TIMEOUT,
  );

  it(
    "keeps the claim after a dispose until the open prompt is answered, then resumes from its hash",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ holdParent: 3 });
      const a = groupDriver({ gateway: chain.gateway(), storage });

      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      a.dispose();

      const b = groupDriver({ gateway: chain.gateway(), storage });
      b.start();
      await vi.waitFor(() => expect(stageOf(b)).toBe("halted"), SETTLE);
      expect(chain.parents).toHaveLength(2);

      chain.approve();
      await vi.waitFor(() => {
        b.retry();
        expect(stageOf(b)).not.toBe("halted");
      }, SETTLE);
      await vi.waitFor(() => expect(stageOf(b)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
      b.dispose();
    },
    TEST_TIMEOUT,
  );

  it(
    "holds a member whose prompt outlived its tab, and skips it once the indexer has it",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ holdParent: 3 });
      const a = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup });

      a.start();
      await vi.waitFor(() => expect(chain.prompting()).toBe(true), SETTLE);
      a.dispose();

      // The first tab died: its claim ran out, and its prompt is still open in the wallet.
      const later = () => NOW_MS + CLAIM_MS + 1;
      const b = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup, now: later });
      b.start();
      await vi.waitFor(() => expect(b.getProgress().failure?.message).toMatch(/prompt was open/), SETTLE);
      expect(b.getProgress().members.map((m) => m.state)).toEqual(["success", "success", "error"]);
      expect(chain.parents).toHaveLength(2);

      chain.approve();
      await vi.waitFor(() => expect(chain.parents).toHaveLength(3), SETTLE);
      b.retry();
      await vi.waitFor(() => expect(stageOf(b)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
      b.dispose();
    },
    TEST_TIMEOUT,
  );
});

describe("A member whose hash no node knows", () => {
  it(
    "is held on every reload until the creator continues, then found by the lookup",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ dropParent: 3 });
      const a = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup });
      a.start();
      await vi.waitFor(() => expect(chain.droppedOut()).toBe(true), SETTLE);
      a.dispose();

      for (const reload of [1, 2]) {
        const b = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup });
        b.start();
        await vi.waitFor(() => expect(b.getProgress().failure?.message, `reload ${reload}`).toMatch(/dropped/), SETTLE);
        b.dispose();
      }
      expect(chain.parents).toHaveLength(2);

      chain.land();
      const c = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup });
      c.start();
      await vi.waitFor(() => expect(c.getProgress().failure?.message).toMatch(/dropped/), SETTLE);
      c.retry();
      await vi.waitFor(() => expect(stageOf(c)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );
});

describe("A driver started again after a dispose", () => {
  it(
    "deploys, as a remounted page's does",
    async () => {
      const chain = groupChain();
      const driver = groupDriver({ gateway: chain.gateway(), storage: createMemoryStorage() });

      driver.dispose();
      driver.start();
      await vi.waitFor(() => expect(stageOf(driver)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );
});

describe("A stale tab", () => {
  it(
    "built before the group was split, adopts the finished group instead of deploying it again",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain();
      const stale = groupDriver({ gateway: chain.gateway(), storage });
      const a = groupDriver({ gateway: chain.gateway(), storage });

      a.start();
      await vi.waitFor(() => expect(stageOf(a)).toBe("complete"), SETTLE);
      stale.start();
      await vi.waitFor(() => expect(stageOf(stale)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );

  it(
    "retrying after another tab finished the group deploys nothing more",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ refuse: (fn, ask) => fn === "openPhasedSession" && ask === 7 });
      const a = groupDriver({ gateway: chain.gateway(), storage });

      a.start();
      await vi.waitFor(() => expect(stageOf(a)).toBe("halted"), SETTLE);
      const b = groupDriver({ gateway: chain.gateway(), storage });
      b.start();
      await vi.waitFor(() => expect(stageOf(b)).toBe("complete"), SETTLE);

      a.retry();
      await vi.waitFor(() => expect(stageOf(a)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );

  it(
    "pressing continue after another tab reset the group starts no new group",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain();
      const a = groupDriver({ gateway: chain.gateway(), storage });
      a.start();
      await vi.waitFor(() => expect(stageOf(a)).toBe("complete"), SETTLE);

      const stale = groupDriver({ gateway: chain.gateway(), storage });
      a.reset();
      stale.retry();

      expect(stale.getProgress().failure).toMatchObject({ retryable: false });
      expect(storage.getItem(RECORD_KEY)).toBeNull();
      expect(chain.parents).toHaveLength(3);
    },
    TEST_TIMEOUT,
  );

  it(
    "starting over keeps a group another tab started since",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ refuse: (fn, ask) => fn === "openPhasedSession" && ask === 1 });
      const stale = groupDriver({ gateway: chain.gateway(), storage, partition: () => partition("key-old") });
      stale.start();
      await vi.waitFor(() => expect(stageOf(stale)).toBe("halted"), SETTLE);

      const other = groupDriver({ gateway: chain.gateway(), storage, partition: () => partition("key-new") });
      other.reset();
      other.start();
      await vi.waitFor(() => expect(stageOf(other)).toBe("complete"), SETTLE);

      stale.reset();

      expect(storage.getItem(RECORD_KEY)).toContain("key-new");
      expect(stale.getProgress().members.every((m) => m.state === "success")).toBe(true);
    },
    TEST_TIMEOUT,
  );
});

describe("A group whose record write fails", () => {
  it(
    "keeps a finished member's run, so the reload records it instead of deploying it again",
    async () => {
      const inner = createMemoryStorage();
      let failing = false;
      const storage: FlowRunStorage = {
        ...inner,
        setItem(key, value) {
          if (failing && key === RECORD_KEY) throw new Error("QuotaExceededError");
          inner.setItem(key, value);
        },
      };
      const chain = groupChain();
      const asked = chain.gateway();
      const watched = groupDriver({
        gateway: {
          ...asked,
          async sendTransaction(tx, opts) {
            const hash = await asked.sendTransaction(tx, opts);
            // Member 1's last batch: the next record write marks it done.
            if (chain.sent() === 3) failing = true;
            return hash;
          },
        },
        storage,
      });

      watched.start();
      await vi.waitFor(() => expect(stageOf(watched)).toBe("halted"), SETTLE);
      expect(watched.getProgress().failure?.message).toMatch(/could not record/);
      expect(chain.parents).toHaveLength(1);
      watched.dispose();

      failing = false;
      const reloaded = groupDriver({ gateway: chain.gateway(), storage });
      reloaded.start();
      await vi.waitFor(() => expect(stageOf(reloaded)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );
});

describe("A member run left for days", () => {
  it(
    "resumes after the default run expiry without opening the member again",
    async () => {
      const storage = createMemoryStorage();
      // Member 2's first batch, the fifth transaction asked for.
      const chain = groupChain({ refuse: (fn, ask) => fn === "deploySessionChildBatch" && ask === 5 });
      const a = groupDriver({ gateway: chain.gateway(), storage });
      a.start();
      await vi.waitFor(() => expect(stageOf(a)).toBe("halted"), SETTLE);
      expect(chain.parents).toHaveLength(2);
      a.dispose();

      const later = groupDriver({ gateway: chain.gateway(), storage, now: () => NOW_MS + 73 * 60 * 60 * 1000 });
      later.start();
      await vi.waitFor(() => expect(stageOf(later)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );
});

describe("A member whose run this browser lost", () => {
  async function lostSecondMember() {
    const storage = createMemoryStorage();
    // Member 2's first batch: its decision market is on chain, its branches are not.
    const chain = groupChain({ refuse: (fn, ask) => fn === "deploySessionChildBatch" && ask === 5 });
    const a = groupDriver({ gateway: chain.gateway(), storage });
    a.start();
    await vi.waitFor(() => expect(stageOf(a)).toBe("halted"), SETTLE);
    a.dispose();
    storage.removeItem(`foresight.tx-flow.${FLOW_ID}.key-a.1`);
    return { storage, chain };
  }

  it(
    "is held for the creator when nothing can look it up",
    async () => {
      const { storage, chain } = await lostSecondMember();
      const b = groupDriver({ gateway: chain.gateway(), storage });

      b.start();
      await vi.waitFor(() => expect(b.getProgress().failure?.message).toMatch(/no longer has its record/), SETTLE);

      expect(chain.parents).toHaveLength(2);
    },
    TEST_TIMEOUT,
  );

  it(
    "is found by the lookup and finished without a second decision market",
    async () => {
      const { storage, chain } = await lostSecondMember();
      const b = groupDriver({ gateway: chain.gateway(), storage, findSession: chain.lookup });

      b.start();
      await vi.waitFor(() => expect(stageOf(b)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );
});

describe("A group and the wallet it was split under", () => {
  it(
    "holds the remaining member on another wallet, signing nothing from it",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ refuse: (fn, ask) => fn === "openPhasedSession" && ask === 7 });
      const a = groupDriver({ gateway: chain.gateway(), storage });
      a.start();
      await vi.waitFor(() => expect(stageOf(a)).toBe("halted"), SETTLE);
      a.dispose();

      const switched = groupDriver({ gateway: chain.gateway(OTHER_WALLET), storage, ctx: () => ctxOf(OTHER_WALLET) });
      switched.start();
      await vi.waitFor(() => expect(stageOf(switched)).toBe("halted"), SETTLE);

      expect(switched.getProgress().failure?.message).toMatch(/Switch back/);
      expect(chain.parents.map((p) => p.from)).not.toContain(OTHER_WALLET);
      switched.dispose();

      const back = groupDriver({ gateway: chain.gateway(), storage });
      back.start();
      await vi.waitFor(() => expect(stageOf(back)).toBe("complete"), SETTLE);
      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );

  it(
    "refuses a prompt once the wallet changes mid-group",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain();
      let wallet = ctxOf();
      const driver = groupDriver({
        gateway: {
          ...chain.gateway(),
          sendTransaction: async (tx, opts) => {
            const hash = await chain.gateway(wallet.deployer).sendTransaction(tx, opts);
            if (chain.parents.length === 2 && chain.sent() === 6) wallet = ctxOf(OTHER_WALLET);
            return hash;
          },
        },
        storage,
        ctx: () => wallet,
      });

      driver.start();
      await vi.waitFor(() => expect(stageOf(driver)).toBe("halted"), SETTLE);

      expect(chain.parents.map((p) => p.from)).toEqual([ctxOf().deployer, ctxOf().deployer]);
      expect(driver.getProgress().failure?.message).toMatch(/Switch back/);
    },
    TEST_TIMEOUT,
  );
});

describe("A group closed while it uploads", () => {
  it.each(["dispose", "reset"] as const)(
    "signs nothing after a %s mid-upload, and stores no partition",
    async (stop) => {
      const storage = createMemoryStorage();
      const chain = groupChain();
      const ipfs = fakeIpfs();
      let release!: () => void;
      const uploaded = new Promise<void>((resolve) => {
        release = resolve;
      });
      const uploadJson = ipfs.uploader.uploadJson;
      ipfs.uploader.uploadJson = async (name, value) => {
        await uploaded;
        return uploadJson(name, value);
      };
      const driver = groupDriver({ gateway: chain.gateway(), storage, ipfs });

      driver.start();
      await vi.waitFor(() => expect(driver.getProgress().uploading).toBe(true), SETTLE);
      driver[stop]();
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(chain.sent()).toBe(0);
      expect(storage.getItem(RECORD_KEY)).toBeNull();
    },
    TEST_TIMEOUT,
  );
});

describe("A stored group after a reload", () => {
  it(
    "resumes from what it stored, with no image files and a draft that no longer holds its outcomes",
    async () => {
      const storage = createMemoryStorage();
      const chain = groupChain({ refuse: (fn, ask) => fn === "openPhasedSession" && ask === 4 });
      const a = groupDriver({ gateway: chain.gateway(), storage });
      a.start();
      await vi.waitFor(() => expect(stageOf(a)).toBe("halted"), SETTLE);
      a.dispose();

      const reloaded = groupDriver({
        gateway: chain.gateway(),
        storage,
        partition: () => {
          throw new Error("the live draft is not read on a resume");
        },
        sources: () => {
          throw new Error('The image "p.jpg" did not survive the last reload. Re-add or remove it.');
        },
      });
      reloaded.start();
      await vi.waitFor(() => expect(stageOf(reloaded)).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(everyMember);
    },
    TEST_TIMEOUT,
  );

  it(
    "shows a failure to store the partition before any member exists",
    async () => {
      const inner = createMemoryStorage();
      const storage: FlowRunStorage = {
        ...inner,
        setItem(key, value) {
          if (key === RECORD_KEY) throw new Error("QuotaExceededError");
          inner.setItem(key, value);
        },
      };
      const chain = groupChain();
      const driver = groupDriver({ gateway: chain.gateway(), storage });

      driver.start();
      await vi.waitFor(() => expect(stageOf(driver)).toBe("halted"), SETTLE);

      expect(driver.getProgress().members).toEqual([]);
      expect(driver.getProgress().failure).toMatchObject({ message: expect.stringMatching(/Quota/), retryable: true });
      expect(chain.sent()).toBe(0);
    },
    TEST_TIMEOUT,
  );
});

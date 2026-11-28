import type { SessionMetadataDocument } from "@foresight/session-metadata";
import { createMemoryStorage, type FlowRunStorage, type TxGateway } from "@foresight/tx-orchestrator";
import { decodeFunctionData, type Hash, type TransactionReceipt } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MetadataUploader } from "@/lib/atlas/types";

import { sessionFactoryAbi } from "@/config/contracts";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import {
  childAddress,
  childDeployedLog,
  DEPLOYER,
  FACTORY,
  minedReceipt,
  PARENT,
  parentDeployedLog,
} from "../../flow/__tests__/support/chainLogs";
import { NOW_MS } from "../../flow/__tests__/support/deployFixtures";
import { CHILD_BATCH_SIZE } from "../../flow/params";
import type { SessionDeployCtx, SessionLookup } from "../../flow/types";
import { setImageFile } from "../../stores/imageStore";
import type { SessionDraft } from "../../types/draft";
import type { SplitPart } from "../../utils/splitDraft";
import { createGroupDeploy, type GroupDeployDriver, type GroupImages } from "../groupDeploy";
import { memberSources } from "../memberSources";
import type { DeploySources } from "../orchestratedDriver";
import { toDeployInput, toMetadataInput } from "../toDeployInput";

const CTX_A: SessionDeployCtx = { chainId: 31337, factory: FACTORY, deployer: DEPLOYER };
const CTX_B: SessionDeployCtx = {
  chainId: 31337,
  factory: "0x2222222222222222222222222222222222222222",
  deployer: "0x3333333333333333333333333333333333333333",
};
const FLOW_ID = "session-create-group-lifetime-test";
const RECORD_KEY = `foresight.session-create-group.${FLOW_ID}`;

/** Phased, so each member is a parent and two batches: three transactions. */
const MEMBER_SIZE = CHILD_BATCH_SIZE + 1;
const SETTLE = { timeout: 10_000 };
const TEST_TIMEOUT = 30_000;
/** Seconds between blocks. */
const BLOCK_SECONDS = 12;

const hashOf = (index: number): Hash => `0x${index.toString(16).padStart(64, "0")}`;

/**
 * A content-addressed store, so the same member uploaded twice gets the same
 * uri, as on IPFS. `hold()` stops the next document upload until `release()`.
 */
function stableIpfs() {
  const stored = new Map<string, unknown>();
  let held: { open: () => void; reached: boolean } | null = null;

  const base: MetadataUploader = {
    async uploadFile(file: File) {
      const uri = `/ipfs/Qm${file.name}-${await file.text()}`;
      stored.set(uri, file.name);
      return uri;
    },
    async uploadJson(_name: string, value: unknown) {
      const body = JSON.stringify(value);
      const uri = `/ipfs/QmDoc${body.length}-${[...body].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}`;
      stored.set(uri, JSON.parse(body));
      return uri;
    },
    async readJson(uri: string) {
      if (!stored.has(uri)) throw new Error(`nothing at ${uri}`);
      return stored.get(uri);
    },
    async isServed(uri: string) {
      return stored.has(uri);
    },
  };

  /** One tab's view of the store, whose document uploads `hold` can stop. */
  const gated = () => {
    const uploader: MetadataUploader = {
      ...base,
      async uploadJson(name, value) {
        const gate = held;
        if (gate) {
          gate.reached = true;
          await new Promise<void>((resolve) => (gate.open = resolve));
        }
        return base.uploadJson(name, value);
      },
    };
    return {
      uploader,
      hold() {
        held = { open: () => {}, reached: false };
      },
      reached: () => held?.reached ?? false,
      release() {
        const gate = held;
        held = null;
        gate?.open();
      },
    };
  };

  return { stored, base, gated };
}

/**
 * A factory, and an indexer that ignores sessions opened before `since`. Each mined
 * transaction moves the clock a block. `holdSend` holds the nth send until `releaseSend()`.
 */
function fakeChain(opts: { holdSend?: number } = {}) {
  const parents: Array<{ metadataUri: string; outcomes: string[] }> = [];
  const sessions = new Map<string, { sessionId: bigint; openedAt: number; children: number[] }>();
  const receipts = new Map<Hash, TransactionReceipt>();
  let clock = Math.floor(NOW_MS / 1000);
  let sends = 0;
  let nextSession = 0n;
  let releaseHeld = () => {};
  const heldSend = new Promise<void>((resolve) => (releaseHeld = resolve));

  const mine = (logs: Parameters<typeof minedReceipt>[0], at: number): Hash => {
    clock += BLOCK_SECONDS;
    const hash = hashOf(at);
    receipts.set(hash, { ...minedReceipt(logs), transactionHash: hash });
    return hash;
  };

  const gateway: TxGateway = {
    async sendTransaction(tx) {
      sends += 1;
      const at = sends;
      if (at === opts.holdSend) await heldSend;
      const call = decodeFunctionData({ abi: sessionFactoryAbi, data: tx.data ?? "0x" });
      if (call.functionName === "openPhasedSession") {
        const [parent, , metadataUri] = call.args;
        nextSession += 1n;
        const sessionId = nextSession;
        parents.push({ metadataUri, outcomes: [...parent.outcomes] });
        sessions.set(metadataUri, { sessionId, openedAt: clock + BLOCK_SECONDS, children: [] });
        return mine([parentDeployedLog({ sessionId })], at);
      }
      if (call.functionName === "deploySessionChildBatch") {
        const [sessionId, children] = call.args;
        const session = [...sessions.values()].find((s) => s.sessionId === sessionId);
        session?.children.push(...children.map((child) => Number(child.parentOutcomeIndex)));
        return mine(
          children.map((child) => childDeployedLog({ sessionId, outcomeIndex: child.parentOutcomeIndex })),
          at,
        );
      }
      throw new Error(`The fake factory has no ${call.functionName}.`);
    },
    waitForReceipt: ({ hash }) => {
      const receipt = receipts.get(hash);
      return receipt ? Promise.resolve(receipt) : new Promise<TransactionReceipt>(() => {});
    },
    getReceipt: async (hash) => receipts.get(hash) ?? null,
    isKnown: async (hash) => receipts.has(hash),
  };

  const findSession: SessionLookup = async ({ metadataUri, since }) => {
    const session = sessions.get(metadataUri);
    if (!session || session.openedAt < since) return null;
    return {
      sessionId: session.sessionId,
      parentMarket: PARENT,
      childMarkets: session.children.map((outcomeIndex) => ({
        outcomeIndex,
        address: childAddress(outcomeIndex + 10),
      })),
    };
  };

  return {
    gateway,
    parents,
    findSession,
    chainTime: () => Promise.resolve(clock),
    sent: () => sends,
    releaseSend: () => releaseHeld(),
  };
}

/** Three members, labelled apart so a deploy shows which member it is. */
function partition(groupKey: string): SplitPart[] {
  return partQuestions(3).map((question, index) => {
    const draft = wideDraft(MEMBER_SIZE, { multi: true, name: question });
    return {
      draft: {
        ...draft,
        outcomes: draft.outcomes.map((o, i) => ({
          ...o,
          id: `m${index}-${i}`,
          label: `Director ${index}-${i}`,
          displayName: `Director ${index}-${i}`,
        })),
      },
      group: { key: groupKey, title: "Best director", index, count: 3 },
    };
  });
}

const stubSources = (part: SplitPart): DeploySources => ({
  deploy: toDeployInput(part.draft),
  metadata: toMetadataInput(part.draft),
  images: { hero: new File(["hero-bytes"], "hero.jpg", { type: "image/jpeg" }) },
});

/** Sources that refuse the given member once, before anything is uploaded or stored. */
function refusingOnce(index: number) {
  let refused = false;
  return (part: SplitPart): DeploySources => {
    if (part.group.index === index && !refused) {
      refused = true;
      throw new Error("The upload was refused.");
    }
    return stubSources(part);
  };
}

function groupDriver(args: {
  chain: ReturnType<typeof fakeChain>;
  storage: FlowRunStorage;
  uploader: MetadataUploader;
  ctx?: SessionDeployCtx;
  groupKey?: string;
  lookup?: boolean;
  sources?: (part: SplitPart, images: GroupImages | undefined) => DeploySources;
}): GroupDeployDriver {
  return createGroupDeploy({
    gateway: args.chain.gateway,
    uploader: args.uploader,
    ctx: () => args.ctx ?? CTX_A,
    storage: args.storage,
    flowId: FLOW_ID,
    partition: () => partition(args.groupKey ?? "key-a"),
    sources: args.sources ?? stubSources,
    findSession: args.lookup === false ? undefined : args.chain.findSession,
    now: () => NOW_MS,
    chainTime: args.chain.chainTime,
  });
}

const firstOutcomes = (chain: ReturnType<typeof fakeChain>) => chain.parents.map((p) => p.outcomes[0]);
const MEMBER_FIRSTS = ["Director 0-0", "Director 1-0", "Director 2-0"];

/** Lets pending promises run, so a deploy that should not happen has the chance to. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const storedGroupKey = (storage: FlowRunStorage) => {
  const raw = storage.getItem(RECORD_KEY);
  return raw === null ? null : (JSON.parse(raw) as { parts: SplitPart[] }).parts[0]?.group.key;
};

describe("A stale tab's retry", () => {
  it.each([
    ["with a lookup", true],
    ["without a lookup", false],
  ])(
    "deploys nothing once another tab finished the group (%s)",
    async (_, lookup) => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const ipfs = stableIpfs();
      const a = groupDriver({ chain, storage, uploader: ipfs.base, lookup, sources: refusingOnce(0) });
      a.start();
      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      expect(chain.sent()).toBe(0);

      const b = groupDriver({ chain, storage, uploader: ipfs.base, lookup });
      b.start();
      await vi.waitFor(() => expect(b.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);
      const sent = chain.sent();

      a.retry();
      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(chain.sent()).toBe(sent);
      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it.each([
    ["reset", false],
    ["reset and split again", true],
  ])(
    "does not open a member whose group another tab %s while it was uploading",
    async (_, splitAgain) => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const ipfs = stableIpfs();
      const tabA = ipfs.gated();
      const a = groupDriver({ chain, storage, uploader: tabA.uploader });
      tabA.hold();
      a.start();
      await vi.waitFor(() => expect(tabA.reached()).toBe(true), SETTLE);

      const b = groupDriver({ chain, storage, uploader: ipfs.base, groupKey: "key-b", sources: refusingOnce(0) });
      b.reset();
      if (splitAgain) b.start();
      tabA.release();

      await vi.waitFor(
        () => expect(a.getProgress().failure?.message).toBe("This group was reset in another tab."),
        SETTLE,
      );
      expect(chain.sent()).toBe(0);
    },
    TEST_TIMEOUT,
  );

  it(
    "does not open a member another tab finished while the retry was uploading",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const ipfs = stableIpfs();
      const tabA = ipfs.gated();
      const a = groupDriver({ chain, storage, uploader: tabA.uploader, lookup: false, sources: refusingOnce(0) });
      a.start();
      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);

      tabA.hold();
      a.retry();
      await vi.waitFor(() => expect(tabA.reached()).toBe(true), SETTLE);

      const b = groupDriver({ chain, storage, uploader: ipfs.base, lookup: false });
      b.start();
      await vi.waitFor(() => expect(b.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);
      const sent = chain.sent();

      tabA.release();
      await vi.waitFor(() => expect(a.getProgress().failure?.message).toContain("was deployed in another tab"), SETTLE);
      expect(chain.sent()).toBe(sent);

      a.retry();
      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);
      expect(chain.sent()).toBe(sent);
      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it.each([
    ["reset", false],
    ["reset and split again", true],
  ])(
    "signs nothing once another tab %s the group",
    async (_, splitAgain) => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const ipfs = stableIpfs();
      const a = groupDriver({ chain, storage, uploader: ipfs.base, sources: refusingOnce(0) });
      a.start();
      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);

      const b = groupDriver({ chain, storage, uploader: ipfs.base, groupKey: "key-b", sources: refusingOnce(0) });
      b.reset();
      if (splitAgain) {
        b.start();
        await vi.waitFor(() => expect(b.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      }

      a.retry();
      await settle();

      expect(a.getProgress().failure).toMatchObject({
        message: "This group was reset in another tab.",
        retryable: false,
      });
      expect(chain.sent()).toBe(0);
    },
    TEST_TIMEOUT,
  );
});

describe("A group torn down while a member uploads", () => {
  it(
    "sends nothing once it is disposed, and stores no member run",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const tab = stableIpfs().gated();
      const driver = groupDriver({ chain, storage, uploader: tab.uploader });

      tab.hold();
      driver.start();
      await vi.waitFor(() => expect(tab.reached()).toBe(true), SETTLE);
      driver.dispose();
      tab.release();
      await settle();

      expect(chain.sent()).toBe(0);
      expect(storage.keys()).toEqual([RECORD_KEY]);
    },
    TEST_TIMEOUT,
  );

  it(
    "sends nothing once it is reset, and leaves nothing stored",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const tab = stableIpfs().gated();
      const driver = groupDriver({ chain, storage, uploader: tab.uploader });

      tab.hold();
      driver.start();
      await vi.waitFor(() => expect(tab.reached()).toBe(true), SETTLE);
      driver.reset();
      tab.release();
      await settle();

      expect(chain.sent()).toBe(0);
      expect(storage.keys()).toEqual([]);
    },
    TEST_TIMEOUT,
  );

  it(
    "sends nothing from the wallet switched to, and finishes from the first wallet",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const ipfs = stableIpfs();
      const tab = ipfs.gated();
      const before = groupDriver({ chain, storage, uploader: tab.uploader });

      tab.hold();
      before.start();
      await vi.waitFor(() => expect(tab.reached()).toBe(true), SETTLE);
      // The hook rebuilds the driver for the new wallet and disposes the old one.
      before.dispose();
      const switched = groupDriver({ chain, storage, uploader: ipfs.base, ctx: CTX_B });
      switched.start();
      tab.release();
      await settle();

      expect(switched.getProgress().failure?.message).toContain("Switch back");
      expect(chain.sent()).toBe(0);
      switched.dispose();

      const back = groupDriver({ chain, storage, uploader: ipfs.base });
      back.start();
      await vi.waitFor(() => expect(back.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);
      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );
});

describe("Start over in a tab whose group was reset in another tab", () => {
  it(
    "keeps the group the other tab started since",
    async () => {
      const storage = createMemoryStorage();
      // The stale tab's first member, its last batch.
      const chain = fakeChain({ holdSend: 3 });
      const ipfs = stableIpfs();
      const stale = groupDriver({ chain, storage, uploader: ipfs.base });
      stale.start();
      await vi.waitFor(() => expect(chain.sent()).toBe(3), SETTLE);

      const other = groupDriver({ chain, storage, uploader: ipfs.base, groupKey: "key-b" });
      other.reset();
      other.start();
      await vi.waitFor(() => expect(other.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      chain.releaseSend();
      await vi.waitFor(() => expect(stale.getProgress().failure?.message).toContain("reset in another tab"), SETTLE);
      stale.reset();

      expect(storedGroupKey(storage)).toBe("key-b");
      const sent = chain.sent();
      const reopened = groupDriver({ chain, storage, uploader: ipfs.base });
      reopened.start();
      await settle();
      expect(reopened.getProgress()).toMatchObject({ stage: "complete" });
      expect(chain.sent()).toBe(sent);
    },
    TEST_TIMEOUT,
  );

  it(
    "leaves the group of a tab that split after this one opened",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const ipfs = stableIpfs();
      const opened = groupDriver({ chain, storage, uploader: ipfs.base });
      const splitter = groupDriver({ chain, storage, uploader: ipfs.base });
      splitter.start();
      await vi.waitFor(() => expect(splitter.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      opened.reset();

      expect(storedGroupKey(storage)).toBe("key-a");
    },
    TEST_TIMEOUT,
  );
});

describe("A group whose shared hero the gateway lost", () => {
  const heroFile = new File(["hero-bytes"], "hero.jpg", { type: "image/jpeg" });
  const readdedHero = new File(["hero-again"], "hero.jpg", { type: "image/jpeg" });

  afterEach(() => setImageFile("hero", null));

  it(
    "finishes with the hero added again",
    async () => {
      const parts = partition("key-a");
      const live: SessionDraft = { ...wideDraft(0, { multi: true }), outcomes: parts.flatMap((p) => p.draft.outcomes) };
      const ipfs = stableIpfs();
      let lost: string | undefined;
      const uploader: MetadataUploader = {
        ...ipfs.base,
        async uploadFile(file) {
          const uri = await ipfs.base.uploadFile(file);
          lost ??= uri;
          return uri;
        },
        isServed: async (uri) => uri !== lost && (await ipfs.base.isServed(uri)),
      };
      const refuse = refusingOnce(1);
      const sources = (part: SplitPart, images: GroupImages | undefined) => {
        refuse(part);
        return memberSources({ part, images, live, lossAccepted: false });
      };
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const driverWith = () =>
        createGroupDeploy({
          gateway: chain.gateway,
          uploader,
          ctx: () => CTX_A,
          storage,
          flowId: FLOW_ID,
          partition: () => parts,
          sources,
          findSession: chain.findSession,
          now: () => NOW_MS,
          chainTime: chain.chainTime,
        });

      setImageFile("hero", heroFile);
      const before = driverWith();
      before.start();
      await vi.waitFor(() => expect(before.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      expect(chain.parents).toHaveLength(1);
      before.dispose();

      // The reload: the image store is empty.
      setImageFile("hero", null);
      const after = driverWith();
      after.start();
      await vi.waitFor(
        () =>
          expect(after.getProgress().failure?.message).toContain("hero image uploaded earlier can no longer be found"),
        SETTLE,
      );

      setImageFile("hero", readdedHero);
      after.retry();
      await vi.waitFor(() => expect(after.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
      const heroes = chain.parents.map(
        (p) => (ipfs.stored.get(p.metadataUri) as SessionMetadataDocument).session.heroImage,
      );
      expect(heroes[1]).not.toBe(lost);
      expect(await uploader.isServed(heroes[1]!)).toBe(true);
    },
    TEST_TIMEOUT,
  );
});

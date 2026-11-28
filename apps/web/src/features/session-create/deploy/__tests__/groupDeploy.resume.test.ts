import type { SessionMetadataDocument } from "@foresight/session-metadata";
import { createMemoryStorage, type FlowRunStorage, type TxGateway } from "@foresight/tx-orchestrator";
import { decodeFunctionData, type Address, type Hash, type TransactionReceipt } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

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
import { fakeIpfs } from "../../flow/__tests__/support/ipfs";
import { CHILD_BATCH_SIZE } from "../../flow/params";
import type { SessionDeployCtx, SessionLookup } from "../../flow/types";
import { imageSlot, setImageFile } from "../../stores/imageStore";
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
const FLOW_ID = "session-create-group-resume-test";
const GROUP_KEY_PREFIX = "foresight.session-create-group.";

const hashOf = (index: number): Hash => `0x${index.toString(16).padStart(64, "0")}`;

type Parent = { metadataUri: string; outcomes: string[]; to: Address };

/**
 * A factory that answers with the logs the real one would emit, and an indexer
 * over what it opened. `reject` refuses the nth transaction (1-based) once;
 * `lostParent` lands the nth decision market but never answers its send, as a
 * tab closed with the wallet open; `droppedParent` lands it under a hash the node
 * does not know.
 */
function fakeChain(opts: { reject?: number; lostParent?: number; droppedParent?: number } = {}) {
  const parents: Parent[] = [];
  const sessions = new Map<string, { sessionId: bigint; children: number[] }>();
  const receipts = new Map<Hash, TransactionReceipt>();
  let sends = 0;
  let parentAsks = 0;
  let nextSession = 0n;
  let rejected = false;

  const mine = (logs: Parameters<typeof minedReceipt>[0]): Hash => {
    const hash = hashOf(sends);
    receipts.set(hash, { ...minedReceipt(logs), transactionHash: hash });
    return hash;
  };

  const gateway: TxGateway = {
    async sendTransaction(tx) {
      sends += 1;
      if (!rejected && sends === opts.reject) {
        rejected = true;
        throw new Error("User rejected the request.");
      }
      const call = decodeFunctionData({ abi: sessionFactoryAbi, data: tx.data ?? "0x" });
      if (call.functionName === "openPhasedSession") {
        parentAsks += 1;
        const [parent, , metadataUri] = call.args;
        nextSession += 1n;
        const sessionId = nextSession;
        parents.push({ metadataUri, outcomes: [...parent.outcomes], to: tx.to });
        sessions.set(metadataUri, { sessionId, children: [] });
        const logs = [parentDeployedLog({ sessionId })];
        if (parentAsks === opts.lostParent) return new Promise<Hash>(() => {});
        if (parentAsks === opts.droppedParent) return hashOf(10_000 + sends);
        return mine(logs);
      }
      if (call.functionName === "deploySessionChildBatch") {
        const [sessionId, children] = call.args;
        const session = [...sessions.values()].find((s) => s.sessionId === sessionId);
        session?.children.push(...children.map((child) => Number(child.parentOutcomeIndex)));
        return mine(children.map((child) => childDeployedLog({ sessionId, outcomeIndex: child.parentOutcomeIndex })));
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

  const findSession: SessionLookup = async ({ metadataUri }) => {
    const session = sessions.get(metadataUri);
    if (!session) return null;
    return {
      sessionId: session.sessionId,
      parentMarket: PARENT,
      childMarkets: session.children.map((outcomeIndex) => ({
        outcomeIndex,
        address: childAddress(outcomeIndex + 10),
      })),
    };
  };

  return { gateway, parents, findSession, ipfs: fakeIpfs(), sent: () => sends };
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

/** Phased, so each member is a parent and two batches: three transactions. */
const MEMBER_SIZE = CHILD_BATCH_SIZE + 1;
const SETTLE = { timeout: 10_000 };
const TEST_TIMEOUT = 30_000;

const stubSources = (part: SplitPart): DeploySources => ({
  deploy: toDeployInput(part.draft),
  metadata: toMetadataInput(part.draft),
  images: { hero: new File(["hero-bytes"], "hero.jpg", { type: "image/jpeg" }) },
});

function groupDriver(args: {
  chain: ReturnType<typeof fakeChain>;
  storage: FlowRunStorage;
  ctx?: SessionDeployCtx;
  lookup?: boolean;
  now?: number;
  sources?: (part: SplitPart, images: GroupImages | undefined) => DeploySources;
}): GroupDeployDriver {
  return createGroupDeploy({
    gateway: args.chain.gateway,
    uploader: args.chain.ipfs.uploader,
    ctx: () => args.ctx ?? CTX_A,
    storage: args.storage,
    flowId: FLOW_ID,
    partition: () => partition("key-a"),
    sources: args.sources ?? stubSources,
    findSession: args.lookup === false ? undefined : args.chain.findSession,
    now: () => args.now ?? NOW_MS,
    chainTime: () => Promise.resolve(Math.floor(NOW_MS / 1000)),
  });
}

const firstOutcomes = (chain: ReturnType<typeof fakeChain>) => chain.parents.map((p) => p.outcomes[0]);
const MEMBER_FIRSTS = ["Director 0-0", "Director 1-0", "Director 2-0"];

/** Lets pending promises run, so a deploy that should not happen has the chance to. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("A resumed group deploys only the members still missing", () => {
  it(
    "recovers a member whose completion could not be written, instead of paying for it again",
    async () => {
      const base = createMemoryStorage();
      let refused = false;
      const storage: FlowRunStorage = {
        ...base,
        setItem(key, value) {
          const done = key.startsWith(GROUP_KEY_PREFIX) && (JSON.parse(value) as { done: unknown[] }).done[0];
          if (done && !refused) {
            refused = true;
            throw new Error("The quota has been exceeded.");
          }
          base.setItem(key, value);
        },
      };
      const chain = fakeChain();
      const before = groupDriver({ chain, storage });

      before.start();
      await vi.waitFor(() => expect(before.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      expect(before.getProgress().failure).toMatchObject({
        message: expect.stringContaining("could not record"),
        retryable: true,
      });
      expect(chain.parents).toHaveLength(1);
      before.dispose();

      const after = groupDriver({ chain, storage });
      after.start();
      await vi.waitFor(() => expect(after.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it(
    "recovers it on a retry in the same tab",
    async () => {
      const base = createMemoryStorage();
      let refused = false;
      const storage: FlowRunStorage = {
        ...base,
        setItem(key, value) {
          const done = key.startsWith(GROUP_KEY_PREFIX) && (JSON.parse(value) as { done: unknown[] }).done[0];
          if (done && !refused) {
            refused = true;
            throw new Error("The quota has been exceeded.");
          }
          base.setItem(key, value);
        },
      };
      const chain = fakeChain();
      const driver = groupDriver({ chain, storage });

      driver.start();
      await vi.waitFor(() => expect(driver.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      driver.retry();
      await vi.waitFor(() => expect(driver.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it(
    "continues from storage in a second tab that read the group before the first tab moved on",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain({ reject: 7 });
      const a = groupDriver({ chain, storage });
      a.start();
      const b = groupDriver({ chain, storage });
      expect(b.getProgress().members.map((m) => m.state)).toEqual(["pending", "pending", "pending"]);

      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      expect(chain.parents).toHaveLength(2);
      a.dispose();

      b.start();
      await vi.waitFor(() => expect(b.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it(
    "continues the first tab's group from a second tab opened before it was split",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain({ reject: 7 });
      const b = groupDriver({ chain, storage });
      const a = groupDriver({ chain, storage });

      a.start();
      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      a.dispose();

      b.start();
      await vi.waitFor(() => expect(b.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it(
    "deploys nothing from a second tab once the first finished the group",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      const a = groupDriver({ chain, storage });
      a.start();
      const b = groupDriver({ chain, storage });

      await vi.waitFor(() => expect(a.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);
      const sent = chain.sent();

      b.start();
      await settle();

      expect(b.getProgress()).toMatchObject({ stage: "complete" });
      expect(chain.sent()).toBe(sent);
      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it(
    "resumes a member's branches after its run passed the default expiry",
    async () => {
      const storage = createMemoryStorage();
      // Member 1 is sends 1-3; member 2's parent is 4 and its first batch 5.
      const chain = fakeChain({ reject: 5 });
      const before = groupDriver({ chain, storage });

      before.start();
      await vi.waitFor(() => expect(before.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      expect(before.getProgress().members.map((m) => m.state)).toEqual(["success", "error", "pending"]);
      before.dispose();

      const fourDaysLater = NOW_MS + 4 * 24 * 60 * 60 * 1000;
      const after = groupDriver({ chain, storage, now: fourDaysLater });
      after.start();
      await vi.waitFor(() => expect(after.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it(
    "resumes a member whose wallet prompt was open when the tab closed, without opening it twice",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain({ lostParent: 2 });
      const before = groupDriver({ chain, storage });

      before.start();
      await vi.waitFor(() => expect(chain.parents).toHaveLength(2), SETTLE);
      before.dispose();

      const after = groupDriver({ chain, storage });
      after.start();
      await vi.waitFor(() => expect(after.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
    },
    TEST_TIMEOUT,
  );

  it.each([
    ["whose hash the node lost", { droppedParent: 2 }],
    ["whose wallet prompt was open when the tab closed", { lostParent: 2 }],
  ])(
    "holds a member %s when nothing can look the session up, and does not sign it again",
    async (_, opts) => {
      const storage = createMemoryStorage();
      const chain = fakeChain(opts);
      const before = groupDriver({ chain, storage, lookup: false });

      before.start();
      await vi.waitFor(() => expect(chain.parents).toHaveLength(2), SETTLE);
      await settle();
      before.dispose();

      const after = groupDriver({ chain, storage, lookup: false });
      after.start();
      await vi.waitFor(() => expect(after.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      after.retry();
      await settle();

      expect(after.getProgress().failure).toMatchObject({
        message: expect.stringContaining("may already be on chain"),
        retryable: false,
      });
      expect(chain.parents).toHaveLength(2);
    },
    TEST_TIMEOUT,
  );
});

describe("A group split under one wallet", () => {
  it(
    "does not continue a stopped member from another wallet",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain({ reject: 7 });
      const before = groupDriver({ chain, storage });
      before.start();
      await vi.waitFor(() => expect(before.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      before.dispose();
      const sent = chain.sent();

      const switched = groupDriver({ chain, storage, ctx: CTX_B });
      switched.start();
      await settle();

      expect(switched.getProgress()).toMatchObject({
        stage: "halted",
        failure: { message: expect.stringContaining("Switch back"), retryable: true },
      });
      expect(chain.sent()).toBe(sent);
      switched.dispose();

      const back = groupDriver({ chain, storage });
      back.start();
      await vi.waitFor(() => expect(back.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
      expect(chain.parents.map((p) => p.to)).toEqual([FACTORY, FACTORY, FACTORY]);
    },
    TEST_TIMEOUT,
  );

  it(
    "does not start a member that stopped before its run was stored from another wallet",
    async () => {
      const storage = createMemoryStorage();
      const chain = fakeChain();
      let refused = false;
      const before = groupDriver({
        chain,
        storage,
        sources: (part) => {
          if (part.group.index === 2 && !refused) {
            refused = true;
            throw new Error("Pick a hero image before deploying.");
          }
          return stubSources(part);
        },
      });
      before.start();
      await vi.waitFor(() => expect(before.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      expect(chain.parents).toHaveLength(2);
      before.dispose();

      const switched = groupDriver({ chain, storage, ctx: CTX_B });
      switched.start();
      await settle();

      expect(switched.getProgress().failure?.message).toContain("Switch back");
      expect(chain.parents).toHaveLength(2);
    },
    TEST_TIMEOUT,
  );
});

describe("A group's shared images after a reload", () => {
  const heroFile = new File(["hero-bytes"], "hero.jpg", { type: "image/jpeg" });
  const portrait = { id: "img-1", title: "Portrait", fileName: "portrait.jpg" };

  afterEach(() => {
    for (const slot of ["hero", "icon", imageSlot("img-1"), imageSlot("img-2")] as const) setImageFile(slot, null);
  });

  /** The draft the wizard holds: every part's outcomes, the portrait on part 3's first. */
  const liveDraftOf = (parts: SplitPart[], images: SessionDraft["outcomes"][number]["images"]): SessionDraft => ({
    ...wideDraft(0, { multi: true }),
    outcomes: parts.flatMap((p) => p.draft.outcomes).map((o) => (o.id === "m2-0" ? { ...o, images } : o)),
  });

  it(
    "finishes the group with the hero the first members published and an image added again",
    async () => {
      const parts = partition("key-a");
      parts[2]!.draft.outcomes[0] = { ...parts[2]!.draft.outcomes[0]!, images: [portrait] };
      setImageFile("hero", heroFile);
      setImageFile(imageSlot("img-1"), new File(["p"], "portrait.jpg", { type: "image/jpeg" }));

      const ipfs = fakeIpfs();
      const upload = ipfs.uploader.uploadFile.bind(ipfs.uploader);
      let failed = false;
      ipfs.uploader.uploadFile = async (file: File) => {
        if (file.name === "portrait.jpg" && !failed) {
          failed = true;
          throw new Error("The upload was refused.");
        }
        return upload(file);
      };

      const storage = createMemoryStorage();
      const chain = fakeChain();
      let live = liveDraftOf(parts, [portrait]);
      const sources = (part: SplitPart, images: GroupImages | undefined) =>
        memberSources({ part, images, live, lossAccepted: false });
      const driverWith = () =>
        createGroupDeploy({
          gateway: chain.gateway,
          uploader: ipfs.uploader,
          ctx: () => CTX_A,
          storage,
          flowId: FLOW_ID,
          partition: () => parts,
          sources,
          findSession: chain.findSession,
          now: () => NOW_MS,
          chainTime: () => Promise.resolve(Math.floor(NOW_MS / 1000)),
        });

      const before = driverWith();
      before.start();
      await vi.waitFor(() => expect(before.getProgress()).toMatchObject({ stage: "halted" }), SETTLE);
      expect(chain.parents).toHaveLength(2);
      before.dispose();

      // The reload: the image store is empty, the wizard dropped the lost image, the creator added it again.
      setImageFile("hero", null);
      setImageFile(imageSlot("img-1"), null);
      const readded = { id: "img-2", title: "Portrait", fileName: "portrait.jpg" };
      setImageFile(imageSlot("img-2"), new File(["p2"], "portrait.jpg", { type: "image/jpeg" }));
      live = liveDraftOf(parts, [readded]);

      const after = driverWith();
      after.start();
      await vi.waitFor(() => expect(after.getProgress()).toMatchObject({ stage: "complete" }), SETTLE);

      expect(firstOutcomes(chain)).toEqual(MEMBER_FIRSTS);
      const docs = chain.parents.map((p) => ipfs.stored.get(p.metadataUri) as SessionMetadataDocument);
      expect(docs[2]?.session.heroImage).toBe(docs[0]?.session.heroImage);
      expect(docs[2]?.children[0]?.blocks.filter((block) => block.type === "image")).toHaveLength(1);
    },
    TEST_TIMEOUT,
  );
});

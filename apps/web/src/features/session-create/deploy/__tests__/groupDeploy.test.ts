import type { SessionMetadataDocument } from "@foresight/session-metadata";
import { createMemoryStorage, type FlowRunStorage, type TxGateway } from "@foresight/tx-orchestrator";
import { decodeFunctionData, type Hash, type TransactionReceipt } from "viem";
import { describe, expect, it, vi } from "vitest";

import { sessionFactoryAbi } from "@/config/contracts";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import {
  childDeployedLog,
  DEPLOYER,
  FACTORY,
  minedReceipt,
  parentDeployedLog,
} from "../../flow/__tests__/support/chainLogs";
import { NOW_MS } from "../../flow/__tests__/support/deployFixtures";
import { fakeIpfs } from "../../flow/__tests__/support/ipfs";
import { CHILD_BATCH_SIZE } from "../../flow/params";
import type { SessionDeployCtx } from "../../flow/types";
import type { SplitPart } from "../../utils/splitDraft";
import { createGroupDeploy, type GroupDeployDriver } from "../groupDeploy";
import type { DeploySources } from "../orchestratedDriver";
import { toDeployInput, toMetadataInput } from "../toDeployInput";

const ctx: SessionDeployCtx = { chainId: 31337, factory: FACTORY, deployer: DEPLOYER };
const FLOW_ID = "session-create-group-test";

const hashOf = (index: number): Hash => `0x${index.toString(16).padStart(64, "0")}`;

type SentParent = { metadataUri: string; outcomes: string[] };

/**
 * A factory that answers whatever it is sent with the logs the real one would
 * emit, numbering sessions as they open. `rejectParent` makes the wallet refuse
 * that decision market (1-based), once.
 */
function fakeChain(opts: { rejectParent?: number } = {}) {
  const parents: SentParent[] = [];
  const receipts = new Map<Hash, TransactionReceipt>();
  let sends = 0;
  let parentAsks = 0;
  let sessions = 0n;
  let rejected = false;

  const mine = (logs: Parameters<typeof minedReceipt>[0]): Hash => {
    sends += 1;
    const hash = hashOf(sends);
    receipts.set(hash, { ...minedReceipt(logs), transactionHash: hash });
    return hash;
  };

  const gateway: TxGateway = {
    async sendTransaction(tx) {
      const call = decodeFunctionData({ abi: sessionFactoryAbi, data: tx.data ?? "0x" });
      if (call.functionName === "openPhasedSession" || call.functionName === "deploySession") {
        parentAsks += 1;
        if (!rejected && parentAsks === opts.rejectParent) {
          rejected = true;
          throw new Error("User rejected the request.");
        }
      }
      if (call.functionName === "openPhasedSession") {
        const [parent, , metadataUri] = call.args;
        parents.push({ metadataUri, outcomes: [...parent.outcomes] });
        sessions += 1n;
        return mine([parentDeployedLog({ sessionId: sessions })]);
      }
      if (call.functionName === "deploySession") {
        const [config] = call.args;
        parents.push({ metadataUri: config.metadataUri, outcomes: [...config.parent.outcomes] });
        sessions += 1n;
        const sessionId = sessions;
        return mine([
          parentDeployedLog({ sessionId }),
          ...config.children.map((child) => childDeployedLog({ sessionId, outcomeIndex: child.parentOutcomeIndex })),
        ]);
      }
      if (call.functionName === "deploySessionChildBatch") {
        const [sessionId, children] = call.args;
        return mine(children.map((child) => childDeployedLog({ sessionId, outcomeIndex: child.parentOutcomeIndex })));
      }
      throw new Error(`The fake factory has no ${call.functionName}.`);
    },
    waitForReceipt: async ({ hash }) => {
      const receipt = receipts.get(hash);
      if (!receipt) throw new Error(`nothing mined at ${hash}`);
      return receipt;
    },
    async getReceipt(hash) {
      return receipts.get(hash) ?? null;
    },
    async isKnown(hash) {
      return receipts.has(hash);
    },
  };

  return { gateway, parents, sent: () => sends };
}

/**
 * Three members of `size` outcomes each, labelled apart so a deploy shows which
 * member it is. Built by hand: how a draft is chunked is not this suite's concern.
 */
function partition(groupKey: string, size: number): SplitPart[] {
  const questions = partQuestions(3);
  return questions.map((question, index) => {
    const draft = wideDraft(size, { multi: true, name: question });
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

/** Phased, so each member is a parent and two batches. */
const MEMBER_SIZE = CHILD_BATCH_SIZE + 1;

/** Milliseconds; a group is up to nine transactions per tab. */
const SETTLE = { timeout: 10_000 };
const TEST_TIMEOUT = 30_000;

const sources = (part: SplitPart): DeploySources => ({
  deploy: toDeployInput(part.draft),
  metadata: toMetadataInput(part.draft),
  images: { hero: new File(["hero-bytes"], "hero.jpg", { type: "image/jpeg" }) },
});

function groupDriver(args: {
  gateway: TxGateway;
  ipfs: ReturnType<typeof fakeIpfs>;
  storage: FlowRunStorage;
  partition: () => SplitPart[];
}): GroupDeployDriver {
  return createGroupDeploy({
    gateway: args.gateway,
    uploader: args.ipfs.uploader,
    ctx: () => ctx,
    storage: args.storage,
    flowId: FLOW_ID,
    partition: args.partition,
    sources,
    now: () => NOW_MS,
    chainTime: () => Promise.resolve(Math.floor(NOW_MS / 1000)),
  });
}

const documentAt = (ipfs: ReturnType<typeof fakeIpfs>, uri: string) =>
  ipfs.stored.get(uri) as SessionMetadataDocument | undefined;

const outcomesOf = (part: SplitPart | undefined) => part?.draft.outcomes.map((o) => o.label.trim());

describe("A group deploy that stops at its third member", () => {
  it(
    "deploys all three members, each document naming its place in one group",
    async () => {
      const members = partition("key-a", MEMBER_SIZE);
      const ipfs = fakeIpfs();
      const chain = fakeChain();
      const driver = groupDriver({
        gateway: chain.gateway,
        ipfs,
        storage: createMemoryStorage(),
        partition: () => members,
      });

      driver.start();
      await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(members.map(outcomesOf));
      chain.parents.forEach((parent, i) => {
        const doc = documentAt(ipfs, parent.metadataUri);
        expect(doc?.group).toMatchObject({ key: "key-a", index: i, count: 3 });
        // Reindexed from 0, entry i describing the member's own outcome i.
        expect(doc?.children.map((child) => child.outcomeIndex)).toEqual(parent.outcomes.map((_, j) => j));
        expect(doc?.children.map((child) => child.displayName)).toEqual(
          members[i]?.draft.outcomes.map((o) => o.displayName),
        );
      });
    },
    TEST_TIMEOUT,
  );

  it(
    "resumes the third after a reload without deploying the first two again",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = fakeChain({ rejectParent: 3 });
      const frozen = partition("key-a", MEMBER_SIZE);
      const before = groupDriver({ gateway: chain.gateway, ipfs, storage, partition: () => frozen });

      before.start();
      await vi.waitFor(() => expect(before.getProgress().stage).toBe("halted"), SETTLE);
      expect(before.getProgress().members.map((m) => m.state)).toEqual(["success", "success", expect.anything()]);
      expect(chain.parents.map((p) => p.outcomes)).toEqual([outcomesOf(frozen[0]), outcomesOf(frozen[1])]);
      before.dispose();

      // After the reload the draft reads differently and a new key would be drawn.
      const after = groupDriver({
        gateway: chain.gateway,
        ipfs,
        storage,
        partition: () => partition("key-b", MEMBER_SIZE + 1),
      });

      after.start();
      await vi.waitFor(() => expect(after.getProgress().stage).toBe("complete"), SETTLE);

      // One more decision market only, the third member's.
      expect(chain.parents.map((p) => p.outcomes)).toEqual(frozen.map(outcomesOf));
      const doc = documentAt(ipfs, chain.parents[2]!.metadataUri);
      expect(doc?.group).toMatchObject({ key: "key-a", index: 2, count: 3 });
      expect(after.getProgress().members.map((m) => m.state)).toEqual(["success", "success", "success"]);
    },
    TEST_TIMEOUT,
  );

  it(
    "resumes the third on a retry in the same tab, without deploying the first two again",
    async () => {
      const frozen = partition("key-a", MEMBER_SIZE);
      const chain = fakeChain({ rejectParent: 3 });
      const driver = groupDriver({
        gateway: chain.gateway,
        ipfs: fakeIpfs(),
        storage: createMemoryStorage(),
        partition: () => frozen,
      });

      driver.start();
      await vi.waitFor(() => expect(driver.getProgress().stage).toBe("halted"), SETTLE);
      driver.retry();
      await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(frozen.map(outcomesOf));
    },
    TEST_TIMEOUT,
  );
});

describe("A group's partition", () => {
  it(
    "is frozen before the first member deploys, so a reload after the first refusal keeps it",
    async () => {
      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      const chain = fakeChain({ rejectParent: 1 });
      const frozen = partition("key-a", MEMBER_SIZE);
      const before = groupDriver({ gateway: chain.gateway, ipfs, storage, partition: () => frozen });

      before.start();
      await vi.waitFor(() => expect(before.getProgress().stage).toBe("halted"), SETTLE);
      expect(chain.parents).toHaveLength(0);
      before.dispose();

      const after = groupDriver({
        gateway: chain.gateway,
        ipfs,
        storage,
        partition: () => partition("key-b", MEMBER_SIZE + 1),
      });

      after.start();
      await vi.waitFor(() => expect(after.getProgress().stage).toBe("complete"), SETTLE);

      expect(chain.parents.map((p) => p.outcomes)).toEqual(frozen.map(outcomesOf));
      for (const parent of chain.parents) {
        expect(documentAt(ipfs, parent.metadataUri)?.group?.key).toBe("key-a");
      }
    },
    TEST_TIMEOUT,
  );
});

import type { SessionMetadataDocument } from "@foresight/session-metadata";
import { createMemoryStorage, type FlowRunStorage, type TxGateway } from "@foresight/tx-orchestrator";
import { decodeFunctionData, getAddress, type Hash, type TransactionReceipt } from "viem";

import type { GraphqlFetch } from "@/lib/graphql/batcher";

import { sessionFactoryAbi } from "@/config/contracts";

import { partQuestions, wideDraft } from "../../../__tests__/support/wideDraft";
import {
  childAddress,
  childDeployedLog,
  DEPLOYER,
  FACTORY,
  minedReceipt,
  PARENT,
  parentDeployedLog,
} from "../../../flow/__tests__/support/chainLogs";
import { NOW_MS } from "../../../flow/__tests__/support/deployFixtures";
import { fakeIpfs } from "../../../flow/__tests__/support/ipfs";
import { CHILD_BATCH_SIZE } from "../../../flow/params";
import type { SessionDeployCtx, SessionLookup } from "../../../flow/types";
import type { SplitPart } from "../../../utils/splitDraft";
import { createGroupDeploy, type GroupDeployDriver } from "../../groupDeploy";
import type { DeploySources } from "../../orchestratedDriver";
import { createIndexerSessionLookup } from "../../sessionLookup";
import { toDeployInput, toMetadataInput } from "../../toDeployInput";

export const CTX: SessionDeployCtx = { chainId: 31337, factory: FACTORY, deployer: DEPLOYER };

/** Phased, so each member is a parent and two batches. */
export const MEMBER_SIZE = CHILD_BATCH_SIZE + 1;

export const hashOf = (n: number): Hash => `0x${n.toString(16).padStart(64, "0")}`;

/** What the wallet does with one send. */
export type SendPlan =
  | "ok"
  | "decline"
  /** Broadcast, then the wallet throws anyway: the hash never comes back. */
  | { lose: unknown }
  /** Throws without broadcasting. */
  | { refuse: unknown }
  /** The prompt stays open until `approveOpen` or `declineOpen`. */
  | "hang";

export type SendAsk = { fn: string; n: number; parentN: number };

type Session = {
  sessionId: bigint;
  metadataUri: string;
  outcomes: string[];
  block: number;
  hash: Hash;
  children: Map<number, { block: number; hash: Hash }>;
};

/**
 * A factory, a node and an indexer over one chain. Every transaction mines its
 * own block, after which the indexer trails the head by `lag` blocks until waits catch it up.
 */
export function groupChain(opts: { plan?: (ask: SendAsk) => SendPlan; lag?: number } = {}) {
  const sessions: Session[] = [];
  const receipts = new Map<Hash, TransactionReceipt>();
  const open: Array<{ approve: () => void; decline: () => void }> = [];
  let head = 0;
  let sends = 0;
  let parentAsks = 0;
  const trailing = opts.lag ?? 0;
  let lag = trailing;
  const sendLog: string[] = [];

  function mine(receipt: Omit<TransactionReceipt, "transactionHash" | "blockNumber">): Hash {
    head += 1;
    lag = trailing;
    const hash = hashOf(head);
    receipts.set(hash, { ...receipt, transactionHash: hash, blockNumber: BigInt(head) } as TransactionReceipt);
    return hash;
  }

  /** What the factory does with a call, as a mined transaction. */
  function execute(data: `0x${string}`): Hash {
    const call = decodeFunctionData({ abi: sessionFactoryAbi, data });
    if (call.functionName === "openPhasedSession") {
      const [parent, , metadataUri] = call.args;
      const sessionId = BigInt(sessions.length + 1);
      const hash = mine(minedReceipt([parentDeployedLog({ sessionId })]));
      sessions.push({ sessionId, metadataUri, outcomes: [...parent.outcomes], block: head, hash, children: new Map() });
      return hash;
    }
    if (call.functionName === "deploySessionChildBatch") {
      const [sessionId, children] = call.args;
      const session = sessions.find((s) => s.sessionId === sessionId);
      const indices = children.map((child) => Number(child.parentOutcomeIndex));
      // The factory's index check: a batch already there reverts.
      if (!session || indices.some((i) => session.children.has(i))) {
        return mine({ ...minedReceipt([]), status: "reverted" });
      }
      const hash = mine(
        minedReceipt(children.map((child) => childDeployedLog({ sessionId, outcomeIndex: child.parentOutcomeIndex }))),
      );
      for (const i of indices) session.children.set(i, { block: head, hash });
      return hash;
    }
    throw new Error(`The fake factory has no ${call.functionName}.`);
  }

  const gateway: TxGateway = {
    async sendTransaction(tx) {
      const data = tx.data ?? "0x";
      const call = decodeFunctionData({ abi: sessionFactoryAbi, data });
      sends += 1;
      if (call.functionName === "openPhasedSession") parentAsks += 1;
      sendLog.push(call.functionName);
      const plan = opts.plan?.({ fn: call.functionName, n: sends, parentN: parentAsks }) ?? "ok";
      if (plan === "decline") throw new Error("User rejected the request.");
      if (plan === "hang") {
        return new Promise<Hash>((resolve, reject) => {
          open.push({
            approve: () => resolve(execute(data)),
            decline: () => reject(new Error("User rejected the request.")),
          });
        });
      }
      if (plan !== "ok" && "refuse" in plan) throw plan.refuse;
      const hash = execute(data);
      if (plan !== "ok" && "lose" in plan) throw plan.lose;
      return hash;
    },
    waitForReceipt: async ({ hash }) => {
      const receipt = receipts.get(hash);
      if (!receipt) throw new Error(`nothing mined at ${hash}`);
      return receipt;
    },
    getReceipt: async (hash) => receipts.get(hash) ?? null,
    isKnown: async (hash) => receipts.has(hash),
  };

  const processed = () => Math.max(0, head - lag);

  const fetch = (async (_document: unknown, variables?: Record<string, unknown>) => {
    const through = processed();
    const session = sessions.filter((s) => s.metadataUri === variables?.metadataUri && s.block <= through).at(-1);
    return {
      Session: session
        ? [
            {
              sessionId: String(session.sessionId),
              parentMarket: PARENT,
              transactionHash: session.hash,
              children: [...session.children.entries()]
                .filter(([, child]) => child.block <= through)
                .sort(([a], [b]) => a - b)
                .map(([index, child]) => ({
                  id: getAddress(childAddress(index + 10)),
                  parentOutcomeIndex: String(index),
                  transactionHash: child.hash,
                })),
            },
          ]
        : [],
      chain_metadata: [{ latest_processed_block: through, block_height: head }],
    };
  }) as GraphqlFetch;

  return {
    gateway,
    sessions,
    findSession: createIndexerSessionLookup(fetch, () => Promise.resolve(BigInt(head))),
    chainHead: () => Promise.resolve(BigInt(head)),
    /** Each wait lets the indexer process one more block. */
    sleep: async () => {
      lag = Math.max(0, lag - 1);
    },
    setLag: (blocks: number) => {
      lag = blocks;
    },
    sends: () => sends,
    sendLog,
    approveOpen: () => open.shift()?.approve(),
    declineOpen: () => open.shift()?.decline(),
    openPrompts: () => open.length,
  };
}

export type GroupChain = ReturnType<typeof groupChain>;

/** Three members of `size` outcomes, labelled apart. */
export function groupParts(groupKey: string, size = MEMBER_SIZE, count = 3): SplitPart[] {
  return partQuestions(count).map((question, index) => {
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
      group: { key: groupKey, title: "Best director", index, count },
    };
  });
}

export const groupSources = (part: SplitPart): DeploySources => ({
  deploy: toDeployInput(part.draft),
  metadata: toMetadataInput(part.draft),
  images: { hero: new File(["hero-bytes"], "hero.jpg", { type: "image/jpeg" }) },
});

/** A tab: one driver over shared chain, storage and IPFS. */
export function groupTab(args: {
  chain: GroupChain;
  ipfs: ReturnType<typeof fakeIpfs>;
  storage: FlowRunStorage;
  parts: () => SplitPart[];
  gateway?: TxGateway;
  ctx?: () => SessionDeployCtx;
  now?: () => number;
  indexer?: boolean;
  findSession?: SessionLookup;
}): GroupDeployDriver {
  const indexer = args.indexer ?? true;
  return createGroupDeploy({
    gateway: args.gateway ?? args.chain.gateway,
    uploader: args.ipfs.uploader,
    ctx: args.ctx ?? (() => CTX),
    storage: args.storage,
    flowId: "group-recovery-test",
    partition: args.parts,
    sources: groupSources,
    now: args.now ?? (() => NOW_MS),
    chainTime: () => Promise.resolve(Math.floor(NOW_MS / 1000)),
    ...(indexer ? { findSession: args.findSession ?? args.chain.findSession, chainHead: args.chain.chainHead } : {}),
    sleep: args.chain.sleep,
  });
}

/** Each session's place in its group, read off the document it was opened with. */
export function placesOf(chain: GroupChain, ipfs: ReturnType<typeof fakeIpfs>): string[] {
  return chain.sessions.map((session) => {
    const doc = ipfs.stored.get(session.metadataUri) as SessionMetadataDocument | undefined;
    return `${doc?.group?.key}#${doc?.group?.index}`;
  });
}

export const freshWorld = (opts: Parameters<typeof groupChain>[0] = {}) => ({
  chain: groupChain(opts),
  ipfs: fakeIpfs(),
  storage: createMemoryStorage(),
});

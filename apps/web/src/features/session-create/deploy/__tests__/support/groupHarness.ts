import type { FlowRunStorage, TxGateway } from "@foresight/tx-orchestrator";
import { decodeFunctionData, getAddress, type Address, type Hash, type TransactionReceipt } from "viem";

import { sessionFactoryAbi } from "@/config/contracts";

import { partQuestions, wideDraft } from "../../../__tests__/support/wideDraft";
import {
  childAddress,
  childDeployedLog,
  DEPLOYER,
  FACTORY,
  minedReceipt,
  parentDeployedLog,
} from "../../../flow/__tests__/support/chainLogs";
import { NOW_MS } from "../../../flow/__tests__/support/deployFixtures";
import { fakeIpfs } from "../../../flow/__tests__/support/ipfs";
import { CHILD_BATCH_SIZE } from "../../../flow/params";
import type { DeployedMarkets, SessionDeployCtx, SessionLookup } from "../../../flow/types";
import type { SplitPart } from "../../../utils/splitDraft";
import { createGroupDeploy, type GroupDeployDriver, type GroupOwnership } from "../../groupDeploy";
import type { DeploySources } from "../../orchestratedDriver";
import { toDeployInput, toMetadataInput } from "../../toDeployInput";

export const FLOW_ID = "session-create-group-probe";
export const OTHER_WALLET: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
export const ctxOf = (deployer: Address = DEPLOYER): SessionDeployCtx => ({
  chainId: 31337,
  factory: FACTORY,
  deployer,
});

/** Phased, so each member is a parent and two batches. */
export const MEMBER_SIZE = CHILD_BATCH_SIZE + 1;
export const SETTLE = { timeout: 10_000 };
export const TEST_TIMEOUT = 30_000;

export type SentParent = { metadataUri: string; outcomes: string[]; from: Address };

type Call = ReturnType<typeof decodeFunctionData<typeof sessionFactoryAbi>>;

/**
 * A factory that mines what it is sent, and an indexer over what it mined.
 * `holdParent` leaves that decision market's prompt open (1-based) until `approve` or `refuse`.
 * `dropParent` hands back that decision market's hash, which no node knows until `land`.
 * `refuse` decides, per call, whether the wallet declines it once.
 */
export function groupChain(
  opts: {
    holdParent?: number;
    dropParent?: number;
    refuse?: (call: Call["functionName"], ask: number) => boolean;
  } = {},
) {
  const parents: SentParent[] = [];
  const receipts = new Map<Hash, TransactionReceipt>();
  const sessions = new Map<string, { sessionId: bigint; deployer: Address; children: number[] }>();
  const byId = new Map<bigint, string>();
  const refused = new Set<string>();
  let sends = 0;
  let asks = 0;
  let parentAsks = 0;
  let nextSession = 0n;
  let held: { approve: () => void; refuse: () => void } | null = null;
  let dropped: (() => void) | null = null;
  const landed = new Map<Hash, () => void>();

  const nextHash = (): Hash => {
    sends += 1;
    return `0x${sends.toString(16).padStart(64, "0")}`;
  };

  let mining: Hash | null = null;
  const mine = (logs: Parameters<typeof minedReceipt>[0]): Hash => {
    const hash = mining ?? nextHash();
    receipts.set(hash, { ...minedReceipt(logs), transactionHash: hash });
    landed.get(hash)?.();
    return hash;
  };

  function execute(call: Call, from: Address): Hash {
    if (call.functionName === "deploySession") {
      const [config] = call.args;
      parents.push({ metadataUri: config.metadataUri, outcomes: [...config.parent.outcomes], from });
      nextSession += 1n;
      const sessionId = nextSession;
      const children = config.children.map((child) => Number(child.parentOutcomeIndex));
      sessions.set(config.metadataUri, { sessionId, deployer: from, children });
      byId.set(sessionId, config.metadataUri);
      return mine([
        parentDeployedLog({ sessionId }),
        ...config.children.map((child) => childDeployedLog({ sessionId, outcomeIndex: child.parentOutcomeIndex })),
      ]);
    }
    if (call.functionName === "openPhasedSession") {
      const [parent, , metadataUri] = call.args;
      parents.push({ metadataUri, outcomes: [...parent.outcomes], from });
      nextSession += 1n;
      sessions.set(metadataUri, { sessionId: nextSession, deployer: from, children: [] });
      byId.set(nextSession, metadataUri);
      return mine([parentDeployedLog({ sessionId: nextSession })]);
    }
    if (call.functionName === "deploySessionChildBatch") {
      const [sessionId, children] = call.args;
      const session = sessions.get(byId.get(sessionId) ?? "");
      session?.children.push(...children.map((child) => Number(child.parentOutcomeIndex)));
      return mine(children.map((child) => childDeployedLog({ sessionId, outcomeIndex: child.parentOutcomeIndex })));
    }
    throw new Error(`The fake factory has no ${call.functionName}.`);
  }

  function gateway(from: Address = DEPLOYER): TxGateway {
    return {
      async sendTransaction(tx) {
        const call = decodeFunctionData({ abi: sessionFactoryAbi, data: tx.data ?? "0x" });
        asks += 1;
        const refuseKey = `${call.functionName}:${asks}`;
        if (opts.refuse?.(call.functionName, asks) && !refused.has(refuseKey)) {
          refused.add(refuseKey);
          throw new Error("User rejected the request.");
        }
        if (call.functionName === "openPhasedSession") {
          parentAsks += 1;
          if (parentAsks === opts.dropParent) {
            const hash = nextHash();
            dropped = () => {
              mining = hash;
              execute(call, from);
              mining = null;
            };
            return hash;
          }
          if (parentAsks === opts.holdParent) {
            return new Promise<Hash>((resolve, reject) => {
              held = {
                approve: () => {
                  held = null;
                  resolve(execute(call, from));
                },
                refuse: () => {
                  held = null;
                  reject(new Error("User rejected the request."));
                },
              };
            });
          }
        }
        return execute(call, from);
      },
      waitForReceipt: ({ hash, signal }) => {
        const receipt = receipts.get(hash);
        if (receipt) return Promise.resolve(receipt);
        return new Promise((resolve, reject) => {
          landed.set(hash, () => resolve(receipts.get(hash)!));
          signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      },
      getReceipt: async (hash) => receipts.get(hash) ?? null,
      isKnown: async (hash) => receipts.has(hash),
    };
  }

  /** An indexer that is never behind. */
  const lookup: SessionLookup = async ({ deployer, metadataUri }) => {
    const session = sessions.get(metadataUri);
    if (!session || session.deployer.toLowerCase() !== deployer.toLowerCase()) return null;
    return {
      sessionId: session.sessionId,
      parentMarket: getAddress("0x1111111111111111111111111111111111111111"),
      childMarkets: session.children.map((outcomeIndex) => ({
        outcomeIndex,
        address: childAddress(outcomeIndex + 10),
      })),
    } satisfies DeployedMarkets;
  };

  return {
    gateway,
    lookup,
    parents,
    /** Whether the held prompt is open. */
    prompting: () => held !== null,
    /** Whether the dropped hash was handed out. */
    droppedOut: () => dropped !== null,
    land: () => dropped?.(),
    approve: () => held?.approve(),
    refuse: () => held?.refuse(),
    sent: () => sends,
  };
}

/** Three members labelled apart, so a parent shows which member it is. */
export function partition(groupKey: string, size = MEMBER_SIZE): SplitPart[] {
  return partQuestions(3).map((question, index) => {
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

export const outcomesOf = (part: SplitPart | undefined) => part?.draft.outcomes.map((o) => o.label.trim());

export const sources = (part: SplitPart): DeploySources => ({
  deploy: toDeployInput(part.draft),
  metadata: toMetadataInput(part.draft),
  images: { hero: new File(["hero-bytes"], "hero.jpg", { type: "image/jpeg" }) },
});

export function groupDriver(args: {
  gateway: TxGateway;
  storage: FlowRunStorage;
  ipfs?: ReturnType<typeof fakeIpfs>;
  partition?: () => SplitPart[];
  sources?: (part: SplitPart) => DeploySources;
  ctx?: () => SessionDeployCtx;
  findSession?: SessionLookup;
  now?: () => number;
  ownership?: GroupOwnership;
}): GroupDeployDriver {
  return createGroupDeploy({
    gateway: args.gateway,
    uploader: (args.ipfs ?? fakeIpfs()).uploader,
    ctx: args.ctx ?? (() => ctxOf()),
    storage: args.storage,
    flowId: FLOW_ID,
    partition: args.partition ?? (() => partition("key-a")),
    sources: args.sources ?? sources,
    findSession: args.findSession,
    ownership: args.ownership,
    now: args.now ?? (() => NOW_MS),
    chainTime: () => Promise.resolve(Math.floor(NOW_MS / 1000)),
  });
}

/**
 * One lock shared by several tabs' ownership ports. `close` lets go of a tab's
 * claim the way a browser does when its page goes away.
 */
export function sharedLock() {
  let holder: string | null = null;
  return {
    tab(name: string): GroupOwnership {
      return {
        async claim() {
          if (holder !== null) return null;
          holder = name;
          return () => {
            if (holder === name) holder = null;
          };
        },
        heldHere: () => holder === name,
      };
    },
    close(name: string) {
      if (holder === name) holder = null;
    },
    holder: () => holder,
  };
}

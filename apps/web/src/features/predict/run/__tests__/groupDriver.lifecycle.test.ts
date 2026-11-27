import {
  createFlowRunStore,
  createMemoryStorage,
  type FlowRunStore,
  type FlowTx,
  type TxGateway,
} from "@foresight/tx-orchestrator";
import {
  decodeFunctionData,
  parseAbi,
  UserRejectedRequestError,
  type Address,
  type Hash,
  type TransactionReceipt,
} from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SwapQuoter } from "@/lib/swap/types";

import {
  creditsBurned,
  groupChain,
  isBatch,
  isCreditsTransfer,
  isDeposit,
  parentSplits,
  sessionsOf,
} from "./support/groupChain";
import { chainState, fakeCreditsQuoter, fakeQuoter, poolQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, member, members } from "../../flow/__tests__/support/group";
import type { GroupMember, GroupRequest } from "../../flow/group";
import type { OptionChainState, PredictOption, PredictReader } from "../../flow/types";
import { SLIPPAGE_BPS } from "../../oracle/tolerances";
import { previewTrades, type PreviewTrades } from "../../utils/plan";
import { sqrtPriceX96FromPrice } from "../../utils/poolMath";
import { createGroupPredictRun, type GroupHeldTo, type GroupPredictDriver } from "../groupDriver";
import { createRunOwnership, type RunLocks, type RunOwnership } from "../ownership";

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);
const transferred = (tx: FlowTx) => decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args[1];

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function groupRun(opts: {
  chain: ReturnType<typeof groupChain>;
  group: readonly GroupMember[];
  request: () => GroupRequest;
  store?: FlowRunStore;
  quoter?: SwapQuoter;
  gateway?: TxGateway;
  reader?: PredictReader;
  members?: () => readonly GroupMember[];
  ownership?: RunOwnership;
  maySend?: (sessionId: string) => Promise<boolean>;
}) {
  const driver = createGroupPredictRun({
    gateway: opts.gateway ?? opts.chain.gateway,
    reader: opts.reader ?? opts.chain.reader,
    quoter: opts.quoter ?? fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-run",
    store: opts.store ?? createFlowRunStore({ storage: createMemoryStorage() }),
    members: opts.members ?? (() => opts.group),
    request: opts.request,
    ownership: opts.ownership,
    maySend: opts.maySend,
  });
  drivers.push(driver);
  return driver;
}

const subRun = (driver: GroupPredictDriver, sessionId: string) =>
  driver.getProgress().subRuns.find((each) => each.sessionId === sessionId);

const sentFor = (sent: readonly FlowTx[], group: readonly GroupMember[], sessionId: string) =>
  sent.filter((tx) => sessionsOf(tx, group).includes(sessionId));

/** Both of `each`'s pools at its estimate. */
const atEstimate = (each: PredictOption): OptionChainState => {
  const base = chainState();
  return chainState({
    pools: {
      up: { ...base.pools.up, sqrtPriceX96: sqrtPriceX96FromPrice(each.targetPriceWad, true) },
      down: { ...base.pools.down, sqrtPriceX96: sqrtPriceX96FromPrice(WAD - each.targetPriceWad, true) },
    },
  });
};

/** One origin's Web Locks, shared by its tabs: a lock is held until its callback's promise settles. */
function origin() {
  const held = new Set<string>();
  const locks: RunLocks = {
    request: (async (name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) => {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({ name, mode: "exclusive" } as Lock);
      } finally {
        held.delete(name);
      }
    }) as RunLocks["request"],
    query: () => Promise.resolve({ held: [...held].map((name) => ({ name, mode: "exclusive", clientId: "" })) }),
  };
  return { tab: (): RunOwnership => createRunOwnership(locks) };
}

function gate() {
  let open = () => {};
  const shut = new Promise<void>((resolve) => (open = resolve));
  return { shut, open: () => open() };
}

describe("createGroupPredictRun across two tabs (A4, A5, T2, T3)", () => {
  it("lets no second tab drive a group whose first sub-run is quoting after the deposit", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const site = origin();
    const chain = groupChain(group, { collateral: 10n * WAD });
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const held = gate();
    const honest = fakeQuoter();
    const quoterA: SwapQuoter = {
      quote: async (asked) => {
        if (chain.sent.some(isDeposit)) await held.shut;
        return honest.quote(asked);
      },
    };
    const a = groupRun({ chain, group, store, request, quoter: quoterA, ownership: site.tab() });
    a.start();
    await vi.waitFor(() => expect(chain.sent.filter(isDeposit)).toHaveLength(1));

    const b = groupRun({ chain, group, store, request, ownership: site.tab() });
    b.recover();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    b.resume();
    b.retry();
    b.start();
    held.open();
    await vi.waitFor(() => expect(a.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
    expect(b.getProgress().failure?.reason).toBe("elsewhere");
  });

  it("lets no second tab take a group whose trade wallet is still being read before its first send", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const site = origin();
    const chain = groupChain(group);
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const held = gate();
    let reads = 0;
    const readerA: PredictReader = {
      ...chain.reader,
      collateralBalance: async () => {
        if (reads++ === 0) await held.shut;
        return chain.reader.collateralBalance();
      },
    };
    const a = groupRun({ chain, group, store, request, reader: readerA, ownership: site.tab() });
    a.start();
    await vi.waitFor(() => expect(store.load("group-run")).not.toBeNull());

    const b = groupRun({ chain, group, store, request, ownership: site.tab() });
    b.recover();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    b.resume();
    held.open();
    await vi.waitFor(() => expect(a.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
  });
});

describe("createGroupPredictRun's stage with tab ownership", () => {
  it("reads as quoting, never idle, while each sub-run claims its tab lock", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const driver = groupRun({
      chain,
      group,
      ownership: origin().tab(),
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });
    const stages: string[] = [];
    driver.subscribe(() => stages.push(driver.getProgress().stage));

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(stages).not.toContain("idle");
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
  });
});

describe("createGroupPredictRun's sub-runs across two tabs (T2)", () => {
  it("lets no second tab sign a sub-run whose wallet prompt a closed tab left open", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const site = origin();
    const chain = groupChain(group);
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const prompts: Array<() => void> = [];
    const gatewayA: TxGateway = {
      ...chain.gateway,
      sendTransaction: (tx) =>
        isBatch(tx)
          ? new Promise<Hash>((_, reject) =>
              prompts.push(() => reject(new UserRejectedRequestError(new Error("rejected")))),
            )
          : chain.gateway.sendTransaction(tx),
    };
    const a = groupRun({ chain, group, store, request, gateway: gatewayA, ownership: site.tab() });
    a.start();
    await vi.waitFor(() => expect(prompts).toHaveLength(1));
    a.dispose();
    const tabB = site.tab();
    // the group is let go at once; the sub-run only once its prompt is answered
    await vi.waitFor(async () => expect(await tabB.heldElsewhere("group-run")).toBe(false));
    expect(await tabB.heldElsewhere("group-run/session-0")).toBe(true);

    const b = groupRun({ chain, group, store, request, ownership: tabB });
    b.recover();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    b.resume();
    b.retry();

    expect(chain.sent.filter(isBatch)).toEqual([]);
    for (const decline of prompts) decline();
  });
});

describe("createGroupPredictRun's send check per session", () => {
  it("signs nothing for a session whose sends are refused, with the earlier sub-run settled", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const asked: string[] = [];
    const driver = groupRun({
      chain,
      group,
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
      maySend: (sessionId) => {
        asked.push(sessionId);
        return Promise.resolve(sessionId !== "session-1");
      },
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("refused"));

    expect(subRun(driver, "session-0")?.state).toBe("settled");
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
    expect(asked).toContain("session-0");
    expect(asked).toContain("session-1");
  });
});

describe("createGroupPredictRun's trade wallet, read before the first send (A4, T3)", () => {
  it("signs nothing when the trade wallet holds less than shown for the whole group, and can start again", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { collateral: WAD / 2n });
    const funding = { ...cash(2n * WAD), deposit: WAD, collateralBefore: WAD };
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const driver = groupRun({ chain, group, store, request: () => groupRequest(funding, [WAD / 2n, (3n * WAD) / 2n]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));

    expect(chain.sent).toEqual([]);
    expect(store.load("group-run")).toBeNull();

    chain.balances.collateral = WAD;
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([
      WAD / 2n,
      (3n * WAD) / 2n,
    ]);
  });
});

describe("createGroupPredictRun's trade wallet credits, read before the first send (A4, T3)", () => {
  it("signs nothing when the trade wallet holds the credits of one share but two spend them", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { credits: { owner: 0n, executor: WAD } });
    const funding = {
      deposit: 0n,
      depositNative: false,
      collateralIn: 0n,
      collateralBefore: 0n,
      creditsFromEoa: 0n,
      creditsToSpend: 2n * WAD,
    };
    const driver = groupRun({ chain, group, request: () => groupRequest(funding, [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));

    expect(chain.sent).toEqual([]);
    expect(chain.balances.executor).toBe(WAD);
  });
});

describe("createGroupPredictRun on sessions read again between sub-runs (A8, P17)", () => {
  const OTHER: Address = "0x00000000000000000000000000000000000000ee";
  const forgeries: [string, (a: GroupMember, b: GroupMember) => GroupMember][] = [
    ["A's parent", (a, b) => ({ ...b, ctx: { ...b.ctx, parentMarket: a.ctx.parentMarket } })],
    ["another collateral", (_a, b) => ({ ...b, ctx: { ...b.ctx, collateral: OTHER } })],
    [
      "another token for its option",
      (_a, b) => ({
        ...b,
        sessionOptions: [{ ...b.sessionOptions[0]!, upToken: OTHER }, ...b.sessionOptions.slice(1)],
      }),
    ],
  ];

  it.each(forgeries)(
    "stops before session B's first send when B is read with %s, and goes on once read honestly",
    async (_, forge) => {
      const group = members([1, 1]);
      const forged: GroupMember[] = [group[0]!, forge(group[0]!, group[1]!)];
      let live: readonly GroupMember[] = group;
      const chain = groupChain(group, {
        onSend: (tx) => {
          if (isBatch(tx) && sessionsOf(tx, group).includes("session-0")) live = forged;
        },
      });
      const driver = groupRun({
        chain,
        group,
        members: () => live,
        request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
      });

      driver.start();
      await vi.waitFor(() =>
        expect(driver.getProgress().failure).toEqual({ reason: "sessions-changed", retryable: true }),
      );
      expect(subRun(driver, "session-0")?.state).toBe("settled");
      expect(sentFor(chain.sent, group, "session-1")).toEqual([]);

      live = group;
      driver.retry();
      await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
      expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
        { market: group[0]!.ctx.parentMarket, amount: WAD },
        { market: group[1]!.ctx.parentMarket, amount: WAD },
      ]);
    },
  );

  it("plans only the sessions frozen at start when a session joins the group between sub-runs", async () => {
    const group = members([1, 1]);
    const joined = member("session-9", 0xb0, 91, 1);
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (isBatch(tx) && sessionsOf(tx, group).includes("session-0")) live = [...group, joined];
      },
    });
    const driver = groupRun({
      chain,
      group,
      members: () => live,
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => each.sessionId)).toEqual(["session-0", "session-1"]);
    expect(chain.sent.filter((tx) => sessionsOf(tx, [joined]).length > 0)).toEqual([]);
  });
});

describe("createGroupPredictRun when the credited session ends before signing (A4, A5)", () => {
  it("runs the later sessions on cash and leaves that session's credits in the trade wallet", async () => {
    const group = members([1, 1, 1]);
    const first = new Set(group[0]!.options.map((each) => each.childMarket));
    const chain = groupChain(group, {
      credits: { owner: 2n * WAD, executor: 0n },
      state: (each) => (first.has(each.childMarket) ? atEstimate(each) : chainState()),
    });
    const funding = {
      deposit: 2n * WAD,
      depositNative: false,
      collateralIn: 2n * WAD,
      collateralBefore: 0n,
      creditsFromEoa: 2n * WAD,
      creditsToSpend: 2n * WAD,
    };
    const driver = groupRun({ chain, group, request: () => groupRequest(funding, [2n * WAD, WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state])).toEqual([
      ["session-0", "idle"],
      ["session-1", "settled"],
      ["session-2", "settled"],
    ]);
    expect(chain.sent.filter(isCreditsTransfer).map(transferred)).toEqual([2n * WAD]);
    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([2n * WAD]);
    expect(chain.sent.filter(isBatch).map(creditsBurned)).toEqual([0n, 0n]);
    expect(chain.balances.executor).toBe(2n * WAD);
    expect(chain.balances.collateral).toBe(0n);
  });
});

describe("createGroupPredictRun's retry (A5)", () => {
  it("goes on from a wallet rejection in sub-run 2 without splitting sub-run 1's share again", async () => {
    const group = members([1, 1]);
    let rejectB = true;
    const chain = groupChain(group, { rejects: (tx) => rejectB && sessionsOf(tx, group).includes("session-1") });
    const driver = groupRun({ chain, group, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure).toEqual({ reason: "rejected", retryable: true }));

    rejectB = false;
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.market)).toEqual([
      group[0]!.ctx.parentMarket,
      group[1]!.ctx.parentMarket,
    ]);
  });

  it("rebuilds sub-run 2's reverted batch on retry", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const reverted = new Set<Hash>();
    const receipt = (hash: Hash) =>
      ({
        transactionHash: hash,
        status: "reverted",
        blockNumber: 19_000_000n,
        logs: [],
      }) as unknown as TransactionReceipt;
    const gateway: TxGateway = {
      sendTransaction: (tx) => {
        if (reverted.size === 0 && isBatch(tx) && sessionsOf(tx, group).includes("session-1")) {
          const hash = `0x${"ee".repeat(32)}` as Hash;
          reverted.add(hash);
          return Promise.resolve(hash);
        }
        return chain.gateway.sendTransaction(tx);
      },
      waitForReceipt: (asked) =>
        reverted.has(asked.hash) ? Promise.resolve(receipt(asked.hash)) : chain.gateway.waitForReceipt(asked),
      getReceipt: (hash) => (reverted.has(hash) ? Promise.resolve(receipt(hash)) : chain.gateway.getReceipt(hash)),
      isKnown: (hash) => (reverted.has(hash) ? Promise.resolve(true) : chain.gateway.isKnown(hash)),
    };
    const driver = groupRun({ chain, group, gateway, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure).toEqual({ reason: "reverted", retryable: true }));
    expect(subRun(driver, "session-0")?.state).toBe("settled");

    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.market)).toEqual([
      group[0]!.ctx.parentMarket,
      group[1]!.ctx.parentMarket,
    ]);
  });
});

describe("createGroupPredictRun's stored records once it completes (A5, T2)", () => {
  it("clears the record of a session that ended idle after its deposit landed", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const first = new Set(group[0]!.options.map((each) => each.childMarket));
    let atEstimates = false;
    const chain = groupChain(group, {
      state: (each) => (atEstimates && first.has(each.childMarket) ? atEstimate(each) : chainState()),
      onSend: (tx) => {
        if (isDeposit(tx)) atEstimates = true;
      },
    });
    const driver = groupRun({ chain, group, store, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.idle])).toEqual([
      ["session-0", "idle", "at-estimates"],
      ["session-1", "settled", undefined],
    ]);
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(store.load("group-run/session-0")).toBeNull();
    expect(store.load("group-run/session-1")).toBeNull();
    expect(store.load("group-run")).toBeNull();
  });
});

describe("createGroupPredictRun held to each session's plans (A7, P20)", () => {
  const AS_SHOWN = chainState();
  const DEEPER = chainState({ pools: { ...AS_SHOWN.pools, up: { ...AS_SHOWN.pools.up, liquidity: 2n * WAD } } });

  const planOn = (state: OptionChainState, each: PredictOption, split: bigint): PreviewTrades =>
    previewTrades(
      {
        pools: state.pools,
        targetPriceWad: each.targetPriceWad,
        held: state.held,
        splitAmount: state.underlying + split,
      },
      SLIPPAGE_BPS,
    )!;

  const holds = (group: readonly GroupMember[]): GroupHeldTo => {
    const [a] = group[0]!.options;
    const [b] = group[1]!.options;
    return {
      "session-0": { plans: { [a!.childMarket.toLowerCase()]: planOn(AS_SHOWN, a!, WAD) } },
      "session-1": { plans: { [b!.childMarket.toLowerCase()]: planOn(AS_SHOWN, b!, WAD) } },
    };
  };

  it("completes both sub-runs, each held to its own plans, when nothing moved", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { state: () => AS_SHOWN });
    const options = group.flatMap((each) => each.options);
    const driver = groupRun({
      chain,
      group,
      quoter: poolQuoter(options, () => AS_SHOWN),
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });
    const stages: string[] = [];
    driver.subscribe(() => stages.push(driver.getProgress().stage));

    driver.start(holds(group));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(stages).not.toContain("moved");
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([["session-0"], ["session-1"]]);
  });

  it("stops a resumed sub-run B at moved when its pool moved since the stop", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    let moved = false;
    let rejectB = true;
    const state = () => (moved ? DEEPER : AS_SHOWN);
    const chain = groupChain(group, {
      state,
      rejects: (tx) => rejectB && sessionsOf(tx, group).includes("session-1"),
    });
    const options = group.flatMap((each) => each.options);
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);

    const stopped = groupRun({ chain, group, store, request, quoter: poolQuoter(options, state) });
    stopped.start(holds(group));
    await vi.waitFor(() => expect(stopped.getProgress().failure?.reason).toBe("rejected"));
    expect(store.load("group-run/session-1")).not.toBeNull();
    stopped.dispose();

    rejectB = false;
    moved = true;
    const resumed = groupRun({ chain, group, store, request, quoter: poolQuoter(options, state) });
    resumed.recover();
    await vi.waitFor(() => expect(resumed.getProgress().stage).toBe("review"));
    resumed.resume(holds(group));
    await vi.waitFor(() => expect(resumed.getProgress().stage).toBe("moved"));

    expect(subRun(resumed, "session-1")?.state).toBe("moved");
    expect(subRun(resumed, "session-1")?.moved?.markets).toEqual([group[1]!.options[0]!.childMarket]);
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
  });
});

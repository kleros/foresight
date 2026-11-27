import { createFlowRunStore, createMemoryStorage, type FlowRunStore, type FlowTx } from "@foresight/tx-orchestrator";
import { decodeFunctionData, parseAbi } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SwapQuoter } from "@/lib/swap/types";

import {
  batchCalls,
  creditsBurned,
  groupChain,
  isBatch,
  isCreditsTransfer,
  isDeposit,
  namesAny,
  parentSplits,
  sessionsOf,
} from "./support/groupChain";
import { chainState, fakeCreditsQuoter, fakeQuoter, option, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import type { GroupMember, GroupRequest } from "../../flow/group";
import type { PredictOption, PredictSnapshot } from "../../flow/types";
import { sqrtPriceX96FromPrice } from "../../utils/poolMath";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);
const transferred = (tx: FlowTx) => decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args[1];

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function run(
  chain: ReturnType<typeof groupChain>,
  group: readonly GroupMember[],
  store: FlowRunStore,
  quoter: SwapQuoter = fakeQuoter(),
  live: () => readonly GroupMember[] = () => group,
  request: () => GroupRequest = () => groupRequest(cash(2n * WAD), [WAD, WAD]),
) {
  const driver = createGroupPredictRun({
    gateway: chain.gateway,
    reader: chain.reader,
    quoter,
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-run",
    store,
    members: live,
    request,
  });
  drivers.push(driver);
  return driver;
}

const atEstimate = (each: PredictOption) => {
  const base = chainState();
  return chainState({
    pools: {
      up: { ...base.pools.up, sqrtPriceX96: sqrtPriceX96FromPrice(each.targetPriceWad, true) },
      down: { ...base.pools.down, sqrtPriceX96: sqrtPriceX96FromPrice(WAD - each.targetPriceWad, true) },
    },
  });
};

describe("createGroupPredictRun's funding when the first session cannot trade", () => {
  it("reports the first session idle and signs the one deposit in the next", async () => {
    const group = members([1, 1]);
    const first = new Set(group[0]!.options.map((each) => each.childMarket));
    const chain = groupChain(group, {
      state: (each) => (first.has(each.childMarket) ? atEstimate(each) : chainState()),
    });
    const driver = run(chain, group, createFlowRunStore({ storage: createMemoryStorage() }));

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.idle])).toEqual([
      ["session-0", "idle", "at-estimates"],
      ["session-1", "settled", undefined],
    ]);
    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([2n * WAD]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-0"))).toEqual([]);
    expect(chain.balances.collateral).toBe(WAD);
  });
});

describe("createGroupPredictRun's credits, filling the shares in order (A4, P18)", () => {
  const credited = (collateralIn: bigint, credits: bigint) => ({
    deposit: collateralIn,
    depositNative: false,
    collateralIn,
    collateralBefore: 0n,
    creditsFromEoa: credits,
    creditsToSpend: credits,
  });

  it("spends 100 credits over three shares of 50 as 50 + 50 + 0, moving them once", async () => {
    const group = members([1, 1, 1]);
    const chain = groupChain(group, { credits: { owner: 100n * WAD, executor: 0n } });
    const request = () => groupRequest(credited(50n * WAD, 100n * WAD), [50n * WAD, 50n * WAD, 50n * WAD]);
    const driver = run(
      chain,
      group,
      createFlowRunStore({ storage: createMemoryStorage() }),
      fakeQuoter(),
      undefined,
      request,
    );

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isCreditsTransfer).map(transferred)).toEqual([100n * WAD]);
    const burns = chain.sent.filter(isBatch).map((tx) => [sessionsOf(tx, group), creditsBurned(tx)]);
    expect(burns).toEqual([
      [["session-0"], 50n * WAD],
      [["session-1"], 50n * WAD],
      [["session-2"], 0n],
    ]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[2]!.ctx.parentMarket, amount: 50n * WAD },
    ]);
    expect(chain.balances.executor).toBe(0n);
    expect(chain.balances.owner).toBe(0n);
    expect(chain.balances.collateral).toBe(0n);
  });

  it("moves the credits once, in the first sub-run, when a credited session is not the payer", async () => {
    const group = members([1, 1, 1]);
    const chain = groupChain(group, { credits: { owner: WAD, executor: 0n } });
    const request = () => groupRequest(credited(2n * WAD, WAD), [WAD / 2n, 2n * WAD, WAD / 2n]);
    const driver = run(
      chain,
      group,
      createFlowRunStore({ storage: createMemoryStorage() }),
      fakeQuoter(),
      undefined,
      request,
    );

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isCreditsTransfer).map(transferred)).toEqual([WAD]);
    const transfer = chain.sent.findIndex(isCreditsTransfer);
    const firstBatch = chain.sent.findIndex(isBatch);
    expect(transfer).toBeLessThan(firstBatch);
    expect(chain.sent.filter(isBatch).map(creditsBurned)).toEqual([WAD / 2n, WAD / 2n, 0n]);
    expect(chain.balances.executor).toBe(0n);
  });
});

describe("createGroupPredictRun's funding when a recovered first session cannot trade", () => {
  it("keeps the deposit that landed before the stop, and signs no second one", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const first = new Set(group[0]!.options.map((each) => each.childMarket));
    let atEstimates = false;
    let rejectA = true;
    // the fake chain finds a landed deposit from any block, so session 1's own slice is read as it signs
    const depositOfB: bigint[] = [];
    const chain = groupChain(group, {
      rejects: (tx) => rejectA && sessionsOf(tx, group).includes("session-0"),
      state: (each) => (atEstimates && first.has(each.childMarket) ? atEstimate(each) : chainState()),
      onSend: (tx) => {
        const stored = store.load<PredictSnapshot, unknown>("group-run/session-1");
        if (sessionsOf(tx, group).includes("session-1") && stored) depositOfB.push(stored.snapshot.deposit);
      },
    });

    const stopped = run(chain, group, store);
    stopped.start();
    await vi.waitFor(() => expect(stopped.getProgress().failure?.reason).toBe("rejected"));
    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([2n * WAD]);
    stopped.dispose();

    rejectA = false;
    atEstimates = true;
    const resumed = run(chain, group, store);
    resumed.recover();
    await vi.waitFor(() => expect(resumed.getProgress().stage).toBe("review"));
    resumed.resume();
    await vi.waitFor(() => expect(resumed.getProgress().stage).toBe("complete"));

    expect(resumed.getProgress().subRuns.map((each) => [each.sessionId, each.state])).toEqual([
      ["session-0", "idle"],
      ["session-1", "settled"],
    ]);
    expect(depositOfB).toEqual([0n]);
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(chain.balances.collateral).toBe(WAD);
  });
});

describe("createGroupPredictRun when a sub-run stops after its split", () => {
  it("halts at that session rather than report its share idle", async () => {
    // session 1's six options take two batches of five; the second finds no route once the first is out
    const group = members([1, 6]);
    const last = group[1]!.options[5]!;
    let firstOut = false;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-1")) firstOut = true;
      },
    });
    const quoter = fakeQuoter({
      refuse: (request) => firstOut && namesAny([request.tokenIn, request.tokenOut], [last]),
    });
    const driver = run(chain, group, createFlowRunStore({ storage: createMemoryStorage() }), quoter);

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("no-route"));

    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([["session-0"], ["session-1"]]);
    const stopped = driver.getProgress().subRuns.find((each) => each.sessionId === "session-1");
    expect(stopped).toMatchObject({ state: "halted", batchesDone: 1 });
    expect(stopped?.idle).toBeUndefined();
    expect(driver.getProgress().stage).toBe("halted");
  });
});

describe("createGroupPredictRun's stored records", () => {
  it("stores each sub-run under its own flow and step ids", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const chain = groupChain(group, { rejects: (tx) => sessionsOf(tx, group).includes("session-1") });
    const driver = run(chain, group, store);

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("rejected"));

    expect(store.load("group-run/session-0")).toBeNull();
    const stopped = store.load("group-run/session-1");
    expect(stopped?.steps.map((step) => step.stepId)).toEqual(["session-1/create-wallet", "session-1/predict-1"]);
  });

  it("stops before the next sub-run, and keeps no group record, when the record cannot be written", async () => {
    const group = members([1, 1]);
    const storage = createMemoryStorage();
    let groupWrites = 0;
    const store = createFlowRunStore({
      storage: {
        ...storage,
        setItem: (key, value) => {
          if (key.endsWith(".group-run") && ++groupWrites > 1) throw new Error("QuotaExceededError");
          storage.setItem(key, value);
        },
      },
    });
    const chain = groupChain(group);
    const driver = run(chain, group, store);

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("storage"));

    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-0"))).toHaveLength(1);
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-1"))).toEqual([]);
    expect(store.load("group-run")).toBeNull();
  });
});

describe("createGroupPredictRun's estimates", () => {
  /** Session 1 with option 32 moved in place of option 31, as a form changed after Predict would give it. */
  const changed = (group: readonly GroupMember[]): GroupMember[] => [
    group[0]!,
    { ...group[1]!, options: [option(32)] },
  ];
  const optionsOfB = (sent: readonly FlowTx[], group: readonly GroupMember[]) =>
    sent.filter((tx) => isBatch(tx) && sessionsOf(tx, group).includes("session-1")).map((tx) => batchCalls(tx));

  it("signs a later sub-run's estimates as they were at start, whatever the form says by then", async () => {
    const group = members([1, 1]);
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (isDeposit(tx)) live = changed(group);
      },
    });
    const driver = run(chain, group, createFlowRunStore({ storage: createMemoryStorage() }), fakeQuoter(), () => live);

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    const [calls] = optionsOfB(chain.sent, group);
    expect(
      namesAny(
        calls!.map((call) => call.to),
        group[1]!.options,
      ),
    ).toBe(true);
    expect(
      namesAny(
        calls!.map((call) => call.to),
        [option(32)],
      ),
    ).toBe(false);
  });

  it("resumes a sub-run not yet started with its estimates as stored, not the form's", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    let quotesFail = true;
    const honest = fakeQuoter();
    const quoter: SwapQuoter = {
      quote: (request) =>
        quotesFail && namesAny([request.tokenIn, request.tokenOut], group[1]!.options)
          ? Promise.reject(new Error("timeout"))
          : honest.quote(request),
    };
    const chain = groupChain(group);

    const stopped = run(chain, group, store, quoter);
    stopped.start();
    await vi.waitFor(() => expect(stopped.getProgress().failure?.reason).toBe("quote"));
    expect(store.load("group-run/session-1")).toBeNull();
    stopped.dispose();

    quotesFail = false;
    const resumed = run(chain, group, store, quoter, () => changed(group));
    resumed.recover();
    await vi.waitFor(() => expect(resumed.getProgress().stage).toBe("review"));
    resumed.resume();
    await vi.waitFor(() => expect(resumed.getProgress().stage).toBe("complete"));

    const [calls] = optionsOfB(chain.sent, group);
    expect(
      namesAny(
        calls!.map((call) => call.to),
        group[1]!.options,
      ),
    ).toBe(true);
    expect(
      namesAny(
        calls!.map((call) => call.to),
        [option(32)],
      ),
    ).toBe(false);
  });
});

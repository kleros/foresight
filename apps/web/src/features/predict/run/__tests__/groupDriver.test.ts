import { createFlowRunStore, createMemoryStorage, type FlowRunStore, type FlowTx } from "@foresight/tx-orchestrator";
import { decodeFunctionData, encodeFunctionData, parseAbi, type Address } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SwapQuoter } from "@/lib/swap/types";

import {
  creditsBurned,
  groupChain,
  isBatch,
  isCreditsTransfer,
  isDeposit,
  namesAny,
  parentSplits,
  sessionsOf,
} from "./support/groupChain";
import {
  ALGEBRA_ROUTER_ABI,
  chainState,
  fakeCreditsQuoter,
  fakeQuoter,
  poolQuoter,
  WAD,
  type FakeQuoter,
} from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import type { GroupMember, GroupRequest } from "../../flow/group";
import type { OptionChainState, PredictOption } from "../../flow/types";
import { SLIPPAGE_BPS } from "../../oracle/tolerances";
import { previewTrades, type PreviewTrades } from "../../utils/plan";
import { sqrtPriceX96FromPrice } from "../../utils/poolMath";
import { createGroupPredictRun, type GroupHeldTo, type GroupPredictDriver } from "../groupDriver";

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);
const transferred = (tx: FlowTx) => decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args[1];

const ATTACKER: Address = "0x00000000000000000000000000000000000000ee";

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function run(args: {
  chain: ReturnType<typeof groupChain>;
  group: readonly GroupMember[];
  request: () => GroupRequest;
  quoter?: SwapQuoter;
  store?: FlowRunStore;
}) {
  const driver = createGroupPredictRun({
    gateway: args.chain.gateway,
    reader: args.chain.reader,
    quoter: args.quoter ?? fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-run",
    store: args.store ?? createFlowRunStore({ storage: createMemoryStorage() }),
    members: () => args.group,
    request: args.request,
  });
  drivers.push(driver);
  return driver;
}

const subRun = (driver: GroupPredictDriver, sessionId: string) => {
  const found = driver.getProgress().subRuns.find((each) => each.sessionId === sessionId);
  expect(found).toBeDefined();
  return found!;
};

const quotedTokens = (quoter: FakeQuoter) => quoter.requests.flatMap((request) => [request.tokenIn, request.tokenOut]);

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

const of = (group: readonly GroupMember[], option: PredictOption) =>
  group.find((each) => each.options.some((own) => own.childMarket === option.childMarket))!.sessionId;

describe("createGroupPredictRun's sub-runs (A3, A6, P17)", () => {
  it("signs one deposit, then each session's batches at its own parent with its own share", async () => {
    const group = members([2, 2]);
    const chain = groupChain(group);
    const driver = run({ chain, group, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([2n * WAD]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[0]!.ctx.parentMarket, amount: WAD },
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(chain.balances.collateral).toBe(0n);
    for (const tx of chain.sent.filter(isBatch)) expect(sessionsOf(tx, group)).toHaveLength(1);
    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.share])).toEqual([
      ["session-0", "settled", WAD],
      ["session-1", "settled", WAD],
    ]);
  });

  it("batches a 4-event and a 10-event session each by its own options", async () => {
    const group = members([4, 10]);
    const chain = groupChain(group);
    const driver = run({ chain, group, request: () => groupRequest(cash(14n * WAD), [7n * WAD, 7n * WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    const batches = chain.sent.filter(isBatch);
    expect(batches.map((tx) => sessionsOf(tx, group))).toEqual([["session-0"], ["session-1"], ["session-1"]]);
    expect(driver.getProgress().subRuns.map((each) => [each.batches, each.batchesDone])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it("freezes the shares at start, whatever the form says once the run is going", async () => {
    const group = members([2, 2]);
    let request = groupRequest(cash(2n * WAD), [WAD, WAD]);
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (isDeposit(tx)) request = groupRequest(cash(3n * WAD), [2n * WAD, WAD]);
      },
    });
    const driver = run({ chain, group, request: () => request });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
  });
});

describe("createGroupPredictRun's collateral (A4, P18)", () => {
  it("moves and spends 100 credits across three sessions once, in one session", async () => {
    const group = members([5, 10, 4]);
    const chain = groupChain(group, { credits: { owner: 100n * WAD, executor: 0n } });
    const funding = {
      deposit: 200n * WAD,
      depositNative: false,
      collateralIn: 200n * WAD,
      collateralBefore: 0n,
      creditsFromEoa: 100n * WAD,
      creditsToSpend: 100n * WAD,
    };
    const driver = run({
      chain,
      group,
      request: () => groupRequest(funding, [100n * WAD, 100n * WAD, 100n * WAD]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isCreditsTransfer).map(transferred)).toEqual([100n * WAD]);
    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([200n * WAD]);
    const burning = chain.sent.filter((tx) => creditsBurned(tx) > 0n);
    expect(burning).toHaveLength(1);
    expect(creditsBurned(burning[0]!)).toBe(100n * WAD);
    expect(chain.balances.executor).toBe(0n);
    const cashSplit = chain.sent
      .flatMap((tx) => parentSplits(tx, group))
      .reduce((total, split) => total + split.amount, 0n);
    expect(cashSplit).toBe(200n * WAD);
    expect(chain.balances.collateral).toBe(0n);
  });

  it("draws on the trade wallet's collateral once, beside one deposit", async () => {
    const group = members([2, 2]);
    const chain = groupChain(group, { collateral: WAD });
    const funding = { ...cash(2n * WAD), deposit: WAD, collateralBefore: WAD };
    const driver = run({ chain, group, request: () => groupRequest(funding, [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([WAD]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
    expect(chain.balances.collateral).toBe(0n);
  });
});

describe("createGroupPredictRun across a stop (A5, P19)", () => {
  it("resumes at sub-run 2 without splitting or quoting sub-run 1's share again", async () => {
    const group = members([2, 2]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    let rejectB = true;
    const chain = groupChain(group, { rejects: (tx) => rejectB && sessionsOf(tx, group).includes("session-1") });
    let request = groupRequest(cash(2n * WAD), [WAD, WAD]);

    const first = run({ chain, group, store, request: () => request });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("rejected"));
    expect(subRun(first, "session-0").state).toBe("settled");
    expect(subRun(first, "session-1").state).not.toBe("settled");
    first.dispose();

    // the form now says something else; the stored shares stand
    rejectB = false;
    request = groupRequest(cash(3n * WAD), [2n * WAD, WAD]);
    const before = chain.sent.length;
    const quoter = fakeQuoter();
    const second = run({ chain, group, store, quoter, request: () => request });

    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
    expect(chain.sent).toHaveLength(before);
    second.resume();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("complete"));

    const resumed = chain.sent.slice(before);
    expect(resumed.filter(isDeposit)).toEqual([]);
    expect(resumed.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.market)).toEqual([
      group[0]!.ctx.parentMarket,
      group[1]!.ctx.parentMarket,
    ]);
    expect(namesAny(quotedTokens(quoter), group[0]!.options)).toBe(false);
    expect(second.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.share])).toEqual([
      ["session-0", "settled", WAD],
      ["session-1", "settled", WAD],
    ]);
  });

  it.each<[string, "no-route" | "at-estimates"]>([
    ["no route", "no-route"],
    ["every pool at its estimate", "at-estimates"],
  ])("reports the idle share of a later session that ends with %s", async (_, reason) => {
    const group = members([1, 1]);
    const [b] = group[1]!.options;
    let afterA = false;
    const chain = groupChain(group, {
      state: (each) =>
        afterA && reason === "at-estimates" && of(group, each) === "session-1" ? atEstimate(each) : chainState(),
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) afterA = true;
      },
    });
    const quoter = fakeQuoter({
      refuse: (request) => afterA && reason === "no-route" && namesAny([request.tokenIn, request.tokenOut], [b!]),
    });
    const driver = run({ chain, group, quoter, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(subRun(driver, "session-1").state).toBe("idle"));

    expect(subRun(driver, "session-0").state).toBe("settled");
    expect(subRun(driver, "session-1")).toMatchObject({ idle: reason, share: WAD });
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-1"))).toEqual([]);
    expect(chain.balances.collateral).toBe(WAD);
  });
});

describe("createGroupPredictRun when a later session's quote moved (A7, P20)", () => {
  /** The fakes' pools: UP shallow above the estimate, DOWN deep below it. */
  const AS_SHOWN = chainState();
  /** UP four times as deep, so selling it to the estimate takes far more than was shown. */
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

  function setup() {
    const group = members([1, 1]);
    const [a] = group[0]!.options;
    const [b] = group[1]!.options;
    let moved = false;
    const state = () => (moved ? DEEPER : AS_SHOWN);
    const chain = groupChain(group, {
      state,
      onSend: (tx) => {
        // every pool moves once sub-run A's batch is out, A's own included
        if (sessionsOf(tx, group).includes("session-0")) moved = true;
      },
    });
    const driver = run({
      chain,
      group,
      quoter: poolQuoter([a!, b!], state),
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });
    const held: GroupHeldTo = {
      "session-0": { plans: { [a!.childMarket.toLowerCase()]: planOn(AS_SHOWN, a!, WAD) } },
      "session-1": { plans: { [b!.childMarket.toLowerCase()]: planOn(AS_SHOWN, b!, WAD) } },
    };
    return { group, chain, driver, held, a: a!, b: b! };
  }

  it("stops sub-run B at moved, naming only B's option, with sub-run A settled", async () => {
    const { group, chain, driver, held, b } = setup();

    driver.start(held);
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(subRun(driver, "session-0").state).toBe("settled");
    expect(subRun(driver, "session-0").moved).toBeUndefined();
    expect(subRun(driver, "session-1").state).toBe("moved");
    expect(subRun(driver, "session-1").moved?.markets).toEqual([b.childMarket]);
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-1"))).toEqual([]);
    expect(chain.sent.filter(isBatch)).toHaveLength(1);
  });

  it("goes on with sub-run B on confirm, signing A's batch and the deposit no second time", async () => {
    const { group, chain, driver, held } = setup();
    driver.start(held);
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    driver.confirm();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([["session-0"], ["session-1"]]);
    expect(driver.getProgress().subRuns.map((each) => each.state)).toEqual(["settled", "settled"]);
  });
});

/** Answers each quote of `victim`'s tokens with calldata that names `into`'s tokens, or goes through `router`. */
function forging(victim: readonly PredictOption[], forge: { into?: PredictOption; router?: Address }): FakeQuoter {
  const honest = fakeQuoter();
  return {
    requests: honest.requests,
    quote: async (request) => {
      const quote = await honest.quote(request);
      if (!namesAny([request.tokenIn, request.tokenOut], victim)) return quote;
      const into = forge.into;
      if (!into) return { ...quote, router: forge.router ?? quote.router };
      const [params] = decodeFunctionData({ abi: ALGEBRA_ROUTER_ABI, data: quote.data }).args;
      const buys = victim.some((each) => each.underlying === request.tokenIn);
      const data = encodeFunctionData({
        abi: ALGEBRA_ROUTER_ABI,
        functionName: "exactInputSingle",
        // a buy of the other session's DOWN with the victim's underlying, or a sell of its UP for its underlying
        args: [
          {
            ...params,
            ...(buys ? { tokenOut: into.downToken } : { tokenIn: into.upToken, tokenOut: into.underlying }),
          },
        ],
      });
      return { ...quote, data, router: forge.router ?? quote.router };
    },
  };
}

describe("createGroupPredictRun against forged calldata (A3, A8, P17)", () => {
  const batchesOf = (sent: readonly FlowTx[]) => sent.filter(isBatch);

  it("opens no wallet for sub-run A when a quote names session B's tokens", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const quoter = forging(group[0]!.options, { into: group[1]!.options[0]! });
    const driver = run({ chain, group, quoter, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("unlisted"));

    expect(batchesOf(chain.sent)).toEqual([]);
    expect(subRun(driver, "session-0").state).not.toBe("settled");
  });

  it("opens no wallet for sub-run A when a quote's router is unknown", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const quoter = forging(group[0]!.options, { router: ATTACKER });
    const driver = run({ chain, group, quoter, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("unlisted"));

    expect(batchesOf(chain.sent)).toEqual([]);
  });

  it("opens no wallet for sub-run B when its quote names session A's tokens, with A settled", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const quoter = forging(group[1]!.options, { into: group[0]!.options[0]! });
    const driver = run({ chain, group, quoter, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("unlisted"));

    expect(batchesOf(chain.sent).map((tx) => sessionsOf(tx, group))).toEqual([["session-0"]]);
    expect(subRun(driver, "session-0").state).toBe("settled");
    expect(subRun(driver, "session-1").state).not.toBe("settled");
  });
});

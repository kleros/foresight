import {
  createFlowRunStore,
  createMemoryStorage,
  type FlowRunStore,
  type FlowTx,
  type TxGateway,
} from "@foresight/tx-orchestrator";
import { decodeFunctionData, parseAbi, type Hash } from "viem";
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
import { entryStates, origin } from "./support/groupHarness";
import {
  addresses,
  chainState,
  fakeCreditsQuoter,
  fakeQuoter,
  poolQuoter,
  WAD,
} from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members, parentOf } from "../../flow/__tests__/support/group";
import type { GroupFunding, GroupMember, GroupRequest } from "../../flow/group";
import type { OptionChainState, PredictOption, PredictReader } from "../../flow/types";
import { SLIPPAGE_BPS } from "../../oracle/tolerances";
import { previewTrades } from "../../utils/plan";
import { sqrtPriceX96FromPrice } from "../../utils/poolMath";
import { createGroupPredictRun, type GroupHeldTo, type GroupPredictDriver } from "../groupDriver";
import type { RunOwnership } from "../ownership";

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);
const transferred = (tx: FlowTx) => decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args[1];

const GROUP_ID = "group-run";

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

const newStore = () => createFlowRunStore({ storage: createMemoryStorage() });

function run(args: {
  chain: { gateway: TxGateway; reader: PredictReader };
  group: () => readonly GroupMember[];
  request: () => GroupRequest;
  quoter?: SwapQuoter;
  store?: FlowRunStore;
  ownership?: RunOwnership;
  maySend?: (sessionId: string) => Promise<boolean>;
}) {
  const driver = createGroupPredictRun({
    gateway: args.chain.gateway,
    reader: args.chain.reader,
    quoter: args.quoter ?? fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: GROUP_ID,
    store: args.store ?? newStore(),
    members: args.group,
    request: args.request,
    ...(args.ownership ? { ownership: args.ownership } : {}),
    ...(args.maySend ? { maySend: args.maySend } : {}),
  });
  drivers.push(driver);
  return driver;
}

const stateOf = (driver: GroupPredictDriver) =>
  driver.getProgress().subRuns.map((each) => [each.sessionId, each.state]);

const sentFor = (sent: readonly FlowTx[], group: readonly GroupMember[], sessionId: string) =>
  sent.filter((tx) => isBatch(tx) && sessionsOf(tx, group).includes(sessionId));

const OPTION_KEYS = ["childMarket", "underlying", "upToken", "downToken", "invalidToken"] as const;

/** `member` with its first session option's `key` read as another address. */
const lyingAbout = (member: GroupMember, key: (typeof OPTION_KEYS)[number]): GroupMember => {
  const [first, ...rest] = member.sessionOptions;
  return { ...member, sessionOptions: [{ ...first!, [key]: addresses.owner }, ...rest] };
};

describe("createGroupPredictRun against a session read otherwise between sub-runs (A8, T5)", () => {
  const cases: [string, (group: readonly GroupMember[]) => GroupMember][] = [
    ...OPTION_KEYS.map((key): [string, (group: readonly GroupMember[]) => GroupMember] => [
      `an option's ${key}`,
      (group) => lyingAbout(group[1]!, key),
    ]),
    [
      "one option more",
      (group) => ({ ...group[1]!, sessionOptions: [...group[1]!.sessionOptions, group[0]!.sessionOptions[1]!] }),
    ],
    ["one option less", (group) => ({ ...group[1]!, sessionOptions: group[1]!.sessionOptions.slice(1) })],
    [
      "session A's parent",
      (group) => ({ ...group[1]!, ctx: { ...group[1]!.ctx, parentMarket: group[0]!.ctx.parentMarket } }),
    ],
    ["another collateral", (group) => ({ ...group[1]!, ctx: { ...group[1]!.ctx, collateral: parentOf(0xee) } })],
  ];

  it.each(cases)("stops before session B signs when B reads with %s", async (_, lie) => {
    const group = members([1, 1]);
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) live = [group[0]!, lie(group)];
      },
    });
    const driver = run({ chain, group: () => live, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("sessions-changed"));

    expect(stateOf(driver)).toEqual([
      ["session-0", "settled"],
      ["session-1", "pending"],
    ]);
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
    expect(chain.sent.filter(isBatch)).toHaveLength(1);
  });

  it("goes on once the session reads as frozen again", async () => {
    const group = members([1, 1]);
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) live = [group[0]!, lyingAbout(group[1]!, "upToken")];
      },
    });
    const driver = run({ chain, group: () => live, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("sessions-changed"));

    live = group;
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
  });
});

/** The fakes' pools: UP shallow above the estimate, DOWN deep below it. */
const AS_SHOWN = chainState();
/** UP four times as deep, so selling it to the estimate takes far more than was shown. */
const DEEPER = chainState({ pools: { ...AS_SHOWN.pools, up: { ...AS_SHOWN.pools.up, liquidity: 2n * WAD } } });

const heldTo = (group: readonly GroupMember[], share = WAD): GroupHeldTo =>
  Object.fromEntries(
    group.map((member) => {
      const [each] = member.options;
      const plan = previewTrades(
        { pools: AS_SHOWN.pools, targetPriceWad: each!.targetPriceWad, held: AS_SHOWN.held, splitAmount: share },
        SLIPPAGE_BPS,
      )!;
      return [member.sessionId, { plans: { [each!.childMarket.toLowerCase()]: plan } }];
    }),
  );

const optionsOf = (group: readonly GroupMember[]) => group.flatMap((member) => member.options);

describe("createGroupPredictRun's holds (A7, P10, P20)", () => {
  it("starts the first sub-run with its hold, stopping at moved before anything is signed", async () => {
    const group = members([1, 1]);
    const state = () => DEEPER;
    const chain = groupChain(group, { state });
    const driver = run({
      chain,
      group: () => group,
      quoter: poolQuoter(optionsOf(group), state),
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });

    driver.start(heldTo(group));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(stateOf(driver)).toEqual([
      ["session-0", "moved"],
      ["session-1", "pending"],
    ]);
    expect(chain.sent).toEqual([]);
  });

  it("completes held to both sessions when nothing moved", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { state: () => AS_SHOWN });
    const driver = run({
      chain,
      group: () => group,
      quoter: poolQuoter(optionsOf(group), () => AS_SHOWN),
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });

    driver.start(heldTo(group));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(stateOf(driver)).toEqual([
      ["session-0", "settled"],
      ["session-1", "settled"],
    ]);
  });

  /** Stops with session-0's batch rejected, then moves the pools as `moveWhen` says, and recovers in a second driver. */
  async function recoveredAfterStop(moveWhen: "now" | "after-session-0") {
    const group = members([1, 1]);
    const store = newStore();
    let rejectA = true;
    let moved = false;
    const state = () => (moved ? DEEPER : AS_SHOWN);
    const chain = groupChain(group, {
      state,
      rejects: (tx) => rejectA && sessionsOf(tx, group).includes("session-0"),
      onSend: (tx) => {
        if (moveWhen === "after-session-0" && sessionsOf(tx, group).includes("session-0")) moved = true;
      },
    });
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const first = run({ chain, group: () => group, store, request, quoter: poolQuoter(optionsOf(group), state) });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("rejected"));
    first.dispose();

    rejectA = false;
    if (moveWhen === "now") moved = true;
    const second = run({ chain, group: () => group, store, request, quoter: poolQuoter(optionsOf(group), state) });
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
    expect(second.getProgress().recovered?.shares).toEqual([WAD, WAD]);
    return { group, chain, second };
  }

  it("holds the recovered sub-run to what resume was given", async () => {
    const { group, chain, second } = await recoveredAfterStop("now");

    second.resume(heldTo(group));
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("moved"));

    expect(stateOf(second)).toEqual([
      ["session-0", "moved"],
      ["session-1", "pending"],
    ]);
    expect(chain.sent.filter(isBatch)).toEqual([]);
  });

  it("holds every sub-run after the recovered one to what resume was given", async () => {
    const { group, chain, second } = await recoveredAfterStop("after-session-0");

    second.resume(heldTo(group));
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("moved"));

    expect(stateOf(second)).toEqual([
      ["session-0", "settled"],
      ["session-1", "moved"],
    ]);
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
  });
});

const credited = (credits: bigint, collateralIn: bigint): GroupFunding => ({
  deposit: collateralIn,
  depositNative: false,
  collateralIn,
  collateralBefore: 0n,
  creditsFromEoa: credits,
  creditsToSpend: credits,
});

describe("createGroupPredictRun's credits (A4, P18, T3)", () => {
  it("spends 100 credits over three shares of 50 as 50 + 50 + 0, with one transfer", async () => {
    const group = members([1, 1, 1]);
    const chain = groupChain(group, { credits: { owner: 100n * WAD, executor: 0n } });
    const driver = run({
      chain,
      group: () => group,
      request: () => groupRequest(credited(100n * WAD, 50n * WAD), [50n * WAD, 50n * WAD, 50n * WAD]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isCreditsTransfer).map(transferred)).toEqual([100n * WAD]);
    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([50n * WAD]);
    expect(group.map((member) => sentFor(chain.sent, group, member.sessionId).map(creditsBurned))).toEqual([
      [50n * WAD],
      [50n * WAD],
      [0n],
    ]);
    expect(chain.balances).toMatchObject({ collateral: 0n, executor: 0n, owner: 0n });
  });

  it("moves the credits once when a session after the payer spends some of them", async () => {
    const group = members([1, 1, 1]);
    const chain = groupChain(group, { credits: { owner: WAD, executor: 0n } });
    const driver = run({
      chain,
      group: () => group,
      request: () => groupRequest(credited(WAD, 2n * WAD), [WAD / 2n, 2n * WAD, WAD / 2n]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isCreditsTransfer).map(transferred)).toEqual([WAD]);
    expect(chain.sent.map(creditsBurned).filter((burned) => burned > 0n)).toEqual([WAD / 2n, WAD / 2n]);
    expect(chain.balances).toMatchObject({ executor: 0n, owner: 0n });
  });

  it("transfers the credits no second time when the payer ends idle after only its transfer landed", async () => {
    const group = members([1, 1]);
    let transferred = false;
    const chain = groupChain(group, {
      collateral: 2n * WAD,
      credits: { owner: WAD, executor: 0n },
      onSend: (tx) => {
        if (isCreditsTransfer(tx)) transferred = true;
      },
    });
    const quoter = fakeQuoter({
      refuse: (request) => transferred && namesAny([request.tokenIn, request.tokenOut], group[0]!.options),
    });
    const funding: GroupFunding = { ...credited(WAD, WAD), deposit: 0n, collateralBefore: 2n * WAD };
    const driver = run({ chain, group: () => group, quoter, request: () => groupRequest(funding, [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.idle])).toEqual([
      ["session-0", "idle", "no-route"],
      ["session-1", "settled", undefined],
    ]);
    expect(chain.sent.filter(isCreditsTransfer)).toHaveLength(1);
    expect(chain.balances.executor).toBe(WAD);
  });

  it("leaves an idle credited session's credits in the trade wallet and runs the next session on cash", async () => {
    const group = members([1, 1]);
    const [a] = group[0]!.options;
    const atEstimate = (each: PredictOption): OptionChainState =>
      chainState({
        pools: {
          up: { ...AS_SHOWN.pools.up, sqrtPriceX96: sqrtPriceX96FromPrice(each.targetPriceWad, true) },
          down: { ...AS_SHOWN.pools.down, sqrtPriceX96: sqrtPriceX96FromPrice(WAD - each.targetPriceWad, true) },
        },
      });
    const chain = groupChain(group, {
      state: (each) => (each.childMarket === a!.childMarket ? atEstimate(each) : chainState()),
      credits: { owner: WAD, executor: 0n },
    });
    const driver = run({ chain, group: () => group, request: () => groupRequest(credited(WAD, WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.idle])).toEqual([
      ["session-0", "idle", "at-estimates"],
      ["session-1", "settled", undefined],
    ]);
    expect(chain.sent.filter(isCreditsTransfer).map(transferred)).toEqual([WAD]);
    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([WAD]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(chain.sent.map(creditsBurned).filter((burned) => burned > 0n)).toEqual([]);
    expect(chain.balances.executor).toBe(WAD);
  });
});

describe("createGroupPredictRun across tabs and send checks (A4, T2, T3)", () => {
  it("lets a second tab neither start nor recover the group while the first drives it", async () => {
    const group = members([1, 1]);
    const store = newStore();
    let deposited = false;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (isDeposit(tx)) deposited = true;
      },
    });
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => (release = resolve));
    const honest = fakeQuoter();
    // tab A holds on its first quote after the deposit, as a slow quoter would
    const quoter: SwapQuoter = {
      quote: async (request) => {
        if (deposited) await blocked;
        return honest.quote(request);
      },
    };
    const tabs = origin();
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const a = run({ chain, group: () => group, store, quoter, request, ownership: tabs.tab() });
    const b = run({ chain, group: () => group, store, request, ownership: tabs.tab() });

    a.start();
    await vi.waitFor(() => expect(deposited).toBe(true));
    b.start();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    b.retry();
    b.recover();
    b.resume();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    release();
    await vi.waitFor(() => expect(a.getProgress().stage).toBe("complete"));

    expect(sentFor(chain.sent, group, "session-0")).toHaveLength(1);
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
  });

  it("refuses session B's sends while the page says no, and goes on once it says yes", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    let open = false;
    const driver = run({
      chain,
      group: () => group,
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
      maySend: (sessionId) => Promise.resolve(sessionId === "session-0" || open),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("refused"));
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
    expect(stateOf(driver)).toEqual([
      ["session-0", "settled"],
      ["session-1", "halted"],
    ]);

    open = true;
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
    expect(sentFor(chain.sent, group, "session-1")).toHaveLength(1);
  });

  it("signs one deposit when start is pressed again while the trade wallet is read", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => (release = resolve));
    let reads = 0;
    const reader: PredictReader = {
      ...chain.reader,
      collateralBalance: async () => {
        reads += 1;
        if (reads === 1) await blocked;
        return chain.reader.collateralBalance();
      },
    };
    const driver = run({
      chain: { ...chain, reader },
      group: () => group,
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });

    driver.start();
    await vi.waitFor(() => expect(reads).toBe(1));
    driver.start();
    driver.recover();
    expect(driver.getProgress().stage).toBe("quoting");
    release();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toHaveLength(2);
  });

  it("lets a second tab not take up the group while the first reads the trade wallet", async () => {
    const group = members([1, 1]);
    const store = newStore();
    const chain = groupChain(group);
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => (release = resolve));
    let reads = 0;
    const slow: PredictReader = {
      ...chain.reader,
      collateralBalance: async () => {
        reads += 1;
        if (reads === 1) await blocked;
        return chain.reader.collateralBalance();
      },
    };
    const tabs = origin();
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const a = run({ chain: { ...chain, reader: slow }, group: () => group, store, request, ownership: tabs.tab() });
    const b = run({ chain, group: () => group, store, request, ownership: tabs.tab() });

    a.start();
    await vi.waitFor(() => expect(reads).toBe(1));
    b.start();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    b.resume();
    release();
    await vi.waitFor(() => expect(a.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([WAD, WAD]);
  });
});

describe("createGroupPredictRun's trade wallet (A4, T3)", () => {
  it("signs nothing when the trade wallet holds less than the whole group draws on", async () => {
    const group = members([1, 1]);
    const store = newStore();
    const chain = groupChain(group, { collateral: WAD / 2n });
    const funding = { ...cash(2n * WAD), deposit: WAD, collateralBefore: WAD };
    const driver = run({
      chain,
      group: () => group,
      store,
      request: () => groupRequest(funding, [WAD / 2n, (3n * WAD) / 2n]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));

    expect(chain.sent).toEqual([]);
    expect(store.list()).toEqual([]);
  });

  it("starts a later sub-run again once the trade wallet that ran short is topped up", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) chain.balances.collateral = 0n;
      },
    });
    const driver = run({ chain, group: () => group, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);

    chain.balances.collateral = WAD;
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(sentFor(chain.sent, group, "session-1")).toHaveLength(1);
  });
});

describe("createGroupPredictRun's reset (A5, T2)", () => {
  it("plans from the form again after a rejected deposit is thrown away", async () => {
    const group = members([1, 1]);
    const store = newStore();
    let rejecting = true;
    const chain = groupChain(group, { rejects: (tx) => rejecting && isDeposit(tx) });
    let request = groupRequest(cash(2n * WAD), [WAD, WAD]);
    const driver = run({ chain, group: () => group, store, request: () => request });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("rejected"));
    driver.reset();
    expect(driver.getProgress().stage).toBe("idle");
    expect(store.list()).toEqual([]);

    rejecting = false;
    request = groupRequest(cash(6n * WAD), [4n * WAD, 2n * WAD]);
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([6n * WAD]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group)).map((split) => split.amount)).toEqual([
      4n * WAD,
      2n * WAD,
    ]);
  });

  it("throws away the rest of a group that stopped after its first sub-run settled", async () => {
    const group = members([1, 1]);
    const store = newStore();
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) live = [group[0]!];
      },
    });
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const first = run({ chain, group: () => live, store, request });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("sessions-changed"));
    first.dispose();

    const second = run({ chain, group: () => live, store, request });
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().failure?.reason).toBe("sessions-changed"));
    second.reset();

    expect(second.getProgress()).toMatchObject({ stage: "idle", subRuns: [] });
    expect(store.list()).toEqual([]);
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
  });

  it("keeps the group while a sub-run's batch has a hash with no receipt read", async () => {
    const group = members([1, 1]);
    const store = newStore();
    const chain = groupChain(group);
    const hanging = new Set<Hash>();
    const gateway: TxGateway = {
      ...chain.gateway,
      sendTransaction: async (tx) => {
        const hash = await chain.gateway.sendTransaction(tx);
        if (sessionsOf(tx, group).includes("session-1")) hanging.add(hash);
        return hash;
      },
      waitForReceipt: (args) => (hanging.has(args.hash) ? new Promise(() => {}) : chain.gateway.waitForReceipt(args)),
      getReceipt: (hash) => (hanging.has(hash) ? Promise.resolve(null) : chain.gateway.getReceipt(hash)),
    };
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const first = run({ chain: { ...chain, gateway }, group: () => group, store, request });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().stage).toBe("confirming"));
    first.reset();
    expect(store.load(GROUP_ID)).not.toBeNull();
    first.dispose();

    const second = run({ chain: { ...chain, gateway }, group: () => group, store, request });
    second.reset();
    expect(entryStates(store, GROUP_ID)).toEqual({ "session-0": "closed", "session-1": "open" });
  });

  it("leaves no record behind once the group completes, an idle sub-run's included", async () => {
    const group = members([1, 1]);
    const store = newStore();
    const [b] = group[1]!.options;
    let afterA = false;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) afterA = true;
      },
    });
    // session-1's route goes once its entry is open, so it ends idle with an entry to close
    const stored = () => entryStates(store, GROUP_ID)["session-1"] === "open";
    const quoter = fakeQuoter({
      refuse: (request) => afterA && stored() && namesAny([request.tokenIn, request.tokenOut], [b!]),
    });
    const driver = run({
      chain,
      group: () => group,
      store,
      quoter,
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(stateOf(driver)).toEqual([
      ["session-0", "settled"],
      ["session-1", "idle"],
    ]);
    expect(store.list()).toEqual([]);
  });

  it("plans from the form again once the group record is gone, leaving no sub-run record behind", async () => {
    const group = members([1, 1]);
    const store = newStore();
    let rejectB = true;
    const chain = groupChain(group, { rejects: (tx) => rejectB && sessionsOf(tx, group).includes("session-1") });
    let request = groupRequest(cash(2n * WAD), [WAD, WAD]);
    const first = run({ chain, group: () => group, store, request: () => request });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("rejected"));
    first.dispose();
    // the group's record is gone, as when it expires, and with it session-1's entry
    store.clear(GROUP_ID);
    expect(store.list()).toEqual([]);

    rejectB = false;
    request = groupRequest(cash(6n * WAD), [4n * WAD, 2n * WAD]);
    const before = chain.sent.length;
    const second = run({ chain, group: () => group, store, request: () => request });
    second.start();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("complete"));

    expect(chain.sent.slice(before).filter(isDeposit).map(transferred)).toEqual([6n * WAD]);
    expect(
      chain.sent
        .slice(before)
        .flatMap((tx) => parentSplits(tx, group))
        .map((split) => split.amount),
    ).toEqual([4n * WAD, 2n * WAD]);
    expect(store.list()).toEqual([]);
  });

  it("closes an idle sub-run's entry when it ends, while the group goes on", async () => {
    const group = members([1, 1, 1]);
    const store = newStore();
    const [b] = group[1]!.options;
    const stored = () => entryStates(store, GROUP_ID)["session-1"] === "open";
    const quoter = fakeQuoter({
      refuse: (request) => stored() && namesAny([request.tokenIn, request.tokenOut], [b!]),
    });
    const chain = groupChain(group, { rejects: (tx) => sessionsOf(tx, group).includes("session-2") });
    const driver = run({
      chain,
      group: () => group,
      store,
      quoter,
      request: () => groupRequest(cash(3n * WAD), [WAD, WAD, WAD]),
    });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("rejected"));

    expect(stateOf(driver)).toEqual([
      ["session-0", "settled"],
      ["session-1", "idle"],
      ["session-2", "halted"],
    ]);
    expect(entryStates(store, GROUP_ID)).toEqual({ "session-0": "closed", "session-1": "closed", "session-2": "open" });
  });

  it("finishes a group whose last sub-run the tab closed on as it ended idle", async () => {
    const group = members([1, 1]);
    const store = newStore();
    const [b] = group[1]!.options;
    const stored = () => entryStates(store, GROUP_ID)["session-1"] === "open";
    const quoter = fakeQuoter({
      refuse: (request) => stored() && namesAny([request.tokenIn, request.tokenOut], [b!]),
    });
    const chain = groupChain(group);
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const first = run({ chain, group: () => group, store, quoter, request });
    // the tab closes in the same task the idle end is recorded in
    first.subscribe(() => {
      if (first.getProgress().subRuns[1]?.state === "idle") first.dispose();
    });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().subRuns[1]?.state).toBe("idle"));
    expect(entryStates(store, GROUP_ID)).toEqual({ "session-0": "closed", "session-1": "closed" });

    const second = run({ chain, group: () => group, store, request });
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("complete"));

    expect(store.list()).toEqual([]);
  });

  it("leaves a sub-run whose wallet prompt a closed popup left open to that prompt", async () => {
    const group = members([1, 1]);
    const store = newStore();
    const chain = groupChain(group);
    let deposits = 0;
    const gateway: TxGateway = {
      ...chain.gateway,
      sendTransaction: (tx) => {
        if (!isDeposit(tx)) return chain.gateway.sendTransaction(tx);
        deposits += 1;
        return new Promise<Hash>(() => {});
      },
    };
    const tab = origin().tab();
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const first = run({ chain: { ...chain, gateway }, group: () => group, store, request, ownership: tab });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().stage).toBe("signing"));
    first.dispose();
    // the lock manager lets the group's lock go once its request settles
    await new Promise((resolve) => setTimeout(resolve, 0));

    const second = run({ chain: { ...chain, gateway }, group: () => group, store, request, ownership: tab });
    second.start();
    await vi.waitFor(() => expect(second.getProgress().failure?.reason).toBe("prompt-open"));

    expect(deposits).toBe(1);
    expect(chain.sent).toEqual([]);
  });
});

describe("createGroupPredictRun's holds, owner and stored record mid-run (A7, A8, T2, T3, T4)", () => {
  it("keeps the holds through a resume pressed while a sub-run is going", async () => {
    const group = members([1, 1]);
    let moved = false;
    const state = () => (moved ? DEEPER : AS_SHOWN);
    const pressed: { resume?: () => void } = {};
    const chain = groupChain(group, {
      state,
      onSend: (tx) => {
        if (isDeposit(tx)) pressed.resume?.();
        if (sessionsOf(tx, group).includes("session-0")) moved = true;
      },
    });
    const driver = run({
      chain,
      group: () => group,
      quoter: poolQuoter(optionsOf(group), state),
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });
    pressed.resume = () => driver.resume();

    driver.start(heldTo(group));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(stateOf(driver)).toEqual([
      ["session-0", "settled"],
      ["session-1", "moved"],
    ]);
  });

  it("refuses a sub-run's batch once the connected account is another than the run's", async () => {
    const group = members([1, 1]);
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (isDeposit(tx))
          live = group.map((member) => ({ ...member, ctx: { ...member.ctx, owner: addresses.collateral } }));
      },
    });
    const driver = run({ chain, group: () => live, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("unlisted"));

    expect(chain.sent.filter(isBatch)).toEqual([]);
  });

  it("stops before the next sub-run once the connected account is another than the run's", async () => {
    const group = members([1, 1]);
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) {
          live = group.map((member) => ({ ...member, ctx: { ...member.ctx, owner: addresses.collateral } }));
        }
      },
    });
    const driver = run({ chain, group: () => live, request: () => groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("wrong-wallet"));

    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
  });

  it("signs nothing when the trade wallet holds fewer credits than the whole group spends", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { credits: { owner: 0n, executor: WAD } });
    const funding: GroupFunding = { ...credited(2n * WAD, 0n), creditsFromEoa: 0n };
    const driver = run({ chain, group: () => group, request: () => groupRequest(funding, [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));

    expect(chain.sent).toEqual([]);
  });

  it("stops when the record cannot be written after a sub-run, and a later visit signs nothing again", async () => {
    const group = members([1, 1]);
    const base = newStore();
    let refusing = false;
    const store: FlowRunStore = {
      ...base,
      save: (record) => {
        if (refusing && record.flowId === GROUP_ID) throw new Error("The quota has been exceeded.");
        base.save(record);
      },
    };
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) refusing = true;
      },
    });
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const driver = run({ chain, group: () => group, store, request });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("storage"));
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
    expect(entryStates(store, GROUP_ID)).toEqual({ "session-0": "open", "session-1": "pending" });
    driver.dispose();

    refusing = false;
    const later = run({ chain, group: () => group, store, request });
    later.recover();
    await vi.waitFor(() => expect(later.getProgress().stage).toBe("review"));
    const signed = chain.sent.length;
    later.resume();
    // the batch's send is held from before its wallet call; this chain's nonce reads unused, so it is not signed again
    await vi.waitFor(() => expect(later.getProgress().failure?.reason).toBe("held"));

    expect(chain.sent).toHaveLength(signed);
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[0]!.ctx.parentMarket, amount: WAD },
    ]);
  });

  it("holds the next sub-run to what resume was given when it had stored nothing at the stop", async () => {
    const group = members([1, 1]);
    const store = newStore();
    let live: readonly GroupMember[] = group;
    let moved = false;
    const state = () => (moved ? DEEPER : AS_SHOWN);
    const chain = groupChain(group, {
      state,
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) {
          moved = true;
          live = [group[0]!];
        }
      },
    });
    const request = () => groupRequest(cash(2n * WAD), [WAD, WAD]);
    const quoter = () => poolQuoter(optionsOf(group), state);
    const first = run({ chain, group: () => live, store, request, quoter: quoter() });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("sessions-changed"));
    first.dispose();

    live = group;
    const second = run({ chain, group: () => live, store, request, quoter: quoter() });
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
    second.resume(heldTo(group));
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("moved"));

    expect(stateOf(second)).toEqual([
      ["session-0", "settled"],
      ["session-1", "moved"],
    ]);
    expect(sentFor(chain.sent, group, "session-1")).toEqual([]);
  });
});

import type { FlowTx } from "@foresight/tx-orchestrator";
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";

import { tradeExecutorAbi } from "@/config/contracts";

import { UnlistedTxError } from "../allowed";
import {
  assertSubRunListed,
  GroupPlanError,
  GroupSharesError,
  planGroup,
  sameMember,
  splitShares,
  walletDraw,
  type GroupFunding,
  type GroupMember,
} from "../group";
import { ALGEBRA_ROUTER_ABI, addresses, WAD } from "./support/fakes";
import { cash, groupRequest, members, sum } from "./support/group";

const OPTION_KEYS = ["childMarket", "underlying", "upToken", "downToken", "invalidToken"] as const;

/** `b` with its last session option, one it does not move, naming `a`'s first option's `key`. */
function sharing(a: GroupMember, b: GroupMember, key: (typeof OPTION_KEYS)[number]): GroupMember {
  const last = b.sessionOptions.at(-1)!;
  return { ...b, sessionOptions: [...b.sessionOptions.slice(0, -1), { ...last, [key]: a.sessionOptions[0]![key] }] };
}

describe("planGroup's members (A3, P17)", () => {
  it.each(OPTION_KEYS)("refuses two sessions whose options share a %s", (key) => {
    const [a, b] = members([1, 1]);

    expect(() => planGroup([a!, sharing(a!, b!, key)], groupRequest(cash(2n * WAD), [WAD, WAD]))).toThrow(
      GroupPlanError,
    );
  });

  it("refuses a session that reports another session's parent", () => {
    const [a, b] = members([1, 1]);
    const forged = { ...b!, ctx: { ...b!.ctx, parentMarket: a!.ctx.parentMarket } };

    expect(() => planGroup([a!, forged], groupRequest(cash(2n * WAD), [WAD, WAD]))).toThrow(GroupPlanError);
  });

  it("refuses a session that moves an option it does not have", () => {
    const [a, b] = members([1, 1]);
    const forged = { ...a!, options: [...a!.options, b!.options[0]!] };

    expect(() => planGroup([forged, { ...b!, options: [] }], groupRequest(cash(WAD), [WAD, 0n]))).toThrow(
      GroupPlanError,
    );
  });

  it("refuses an xDAI deposit, whose mint is known only once it lands", () => {
    expect(() =>
      planGroup(members([1, 1]), groupRequest({ ...cash(2n * WAD), depositNative: true }, [WAD, WAD])),
    ).toThrow(GroupPlanError);
  });

  it.each([
    ["less", [WAD, WAD - 1n]],
    ["more", [WAD, WAD + 1n]],
  ])("refuses shares that sum to %s than T", (_, shares) => {
    expect(() => planGroup(members([1, 1]), groupRequest(cash(2n * WAD), shares))).toThrow(GroupSharesError);
  });

  it("refuses a run whose deposit and trade wallet hold less than T", () => {
    const funding = { ...cash(2n * WAD), deposit: WAD, collateralBefore: WAD - 1n };

    expect(() => planGroup(members([1, 1]), groupRequest(funding, [WAD, WAD]))).toThrow(GroupPlanError);
  });
});

describe("sameMember (A8, T5)", () => {
  const [a] = members([2]);

  it("holds for the member as frozen", () => {
    expect(sameMember(a!, structuredClone(a!))).toBe(true);
  });

  it.each(OPTION_KEYS)("fails where one option's %s reads otherwise", (key) => {
    const [first, ...rest] = a!.sessionOptions;
    const changed = { ...a!, sessionOptions: [{ ...first!, [key]: addresses.owner }, ...rest] };

    expect(sameMember(a!, changed)).toBe(false);
  });

  it("fails where the session reads its options in another order", () => {
    expect(sameMember(a!, { ...a!, sessionOptions: [...a!.sessionOptions].reverse() })).toBe(false);
  });

  it("fails where the session reads one option more or one less", () => {
    const extra = { ...a!, sessionOptions: [...a!.sessionOptions, members([0, 1])[1]!.sessionOptions[0]!] };
    const missing = { ...a!, sessionOptions: a!.sessionOptions.slice(1) };

    expect(sameMember(a!, extra)).toBe(false);
    expect(sameMember(a!, missing)).toBe(false);
  });

  it.each(["parentMarket", "collateral", "router", "executor", "factory"] as const)(
    "fails where the context's %s reads otherwise",
    (key) => {
      expect(sameMember(a!, { ...a!, ctx: { ...a!.ctx, [key]: addresses.owner } })).toBe(false);
    },
  );

  it("fails where the credits route reads otherwise", () => {
    const credits = { ...a!.ctx.credits!, manager: addresses.owner };

    expect(sameMember(a!, { ...a!, ctx: { ...a!.ctx, credits } })).toBe(false);
    expect(sameMember(a!, { ...a!, ctx: { ...a!.ctx, credits: null } })).toBe(false);
  });
});

describe("planGroup's credits (A4, P18)", () => {
  const credited = (credits: bigint, collateralIn: bigint): GroupFunding => ({
    deposit: collateralIn,
    depositNative: false,
    collateralIn,
    collateralBefore: 0n,
    creditsFromEoa: credits,
    creditsToSpend: credits,
  });

  it("spends 100 credits over three shares of 50 as 50 + 50 + 0, with one transfer", () => {
    const subs = planGroup(
      members([1, 1, 1]),
      groupRequest(credited(100n * WAD, 50n * WAD), splitShares(150n * WAD, [1, 1, 1])),
    );

    expect(subs.map((sub) => sub.request.creditsToSpend)).toEqual([50n * WAD, 50n * WAD, 0n]);
    expect(subs.map((sub) => sub.request.collateralIn)).toEqual([0n, 0n, 50n * WAD]);
    expect(subs.map((sub) => sub.request.creditsFromEoa)).toEqual([100n * WAD, 0n, 0n]);
    expect(subs.map((sub) => sub.request.deposit)).toEqual([50n * WAD, 0n, 0n]);
  });

  it("moves the credits once with the payer when a later session spends some of them too", () => {
    const shares = [WAD / 2n, 2n * WAD, WAD / 2n];
    const subs = planGroup(members([1, 1, 1]), groupRequest(credited(WAD, 2n * WAD), shares));

    expect(subs.map((sub) => sub.request.creditsToSpend)).toEqual([WAD / 2n, WAD / 2n, 0n]);
    expect(subs.map((sub) => sub.request.creditsFromEoa)).toEqual([WAD, 0n, 0n]);
    expect(walletDraw(subs)).toEqual({ collateral: 0n, credits: 0n });
  });

  it("passes the deposit and the transfer to the first session that did not end before signing", () => {
    const subs = planGroup(members([1, 1]), groupRequest(credited(WAD, WAD), [WAD, WAD]), ["session-0"]);

    expect(subs.map((sub) => [sub.request.deposit, sub.request.creditsFromEoa])).toEqual([
      [0n, 0n],
      [WAD, WAD],
    ]);
    // session-0's credits stay in the trade wallet; session-1 spends none of them
    expect(subs.map((sub) => sub.request.creditsToSpend)).toEqual([WAD, 0n]);
  });

  it("draws on the trade wallet's credits for what the sub-runs spend past the one transfer", () => {
    const funding: GroupFunding = { ...credited(2n * WAD, 0n), creditsFromEoa: WAD / 2n };
    const subs = planGroup(members([1, 1]), groupRequest(funding, [WAD, WAD]));

    expect(walletDraw(subs)).toEqual({ collateral: 0n, credits: (3n * WAD) / 2n });
    expect(walletDraw(subs.slice(1))).toEqual({ collateral: 0n, credits: WAD });
  });

  it("draws on the trade wallet for every sub-run left, past the one transfer", () => {
    const funding: GroupFunding = { ...credited(WAD / 2n, 2n * WAD), deposit: WAD, collateralBefore: 2n * WAD };
    const subs = planGroup(members([1, 1]), groupRequest(funding, [WAD + WAD / 4n, WAD + WAD / 4n]));

    expect(sum(subs.map((sub) => sub.request.collateralIn))).toBe(2n * WAD);
    expect(walletDraw(subs)).toEqual({ collateral: 2n * WAD, credits: 0n });
    expect(walletDraw(subs.slice(1))).toEqual({ collateral: WAD + WAD / 4n, credits: 0n });
  });
});

const ROUTER_ABI = parseAbi([
  "function splitPosition(address collateralToken, address market, uint256 amount)",
  "function mergePositions(address collateralToken, address market, uint256 amount)",
]);

const batch = (calls: { to: Address; data: Hex }[]): FlowTx => ({
  to: addresses.executor,
  data: encodeFunctionData({ abi: tradeExecutorAbi, functionName: "batchExecute", args: [calls] }),
});

const router = (functionName: "splitPosition" | "mergePositions", token: Address, market: Address) => ({
  to: addresses.router,
  data: encodeFunctionData({ abi: ROUTER_ABI, functionName, args: [token, market, 7n] }),
});

const swap = (tokenIn: Address, tokenOut: Address) => ({
  to: addresses.swapRouter,
  data: encodeFunctionData({
    abi: ALGEBRA_ROUTER_ABI,
    functionName: "exactInputSingle",
    args: [
      {
        tokenIn,
        tokenOut,
        recipient: addresses.executor,
        deadline: 1_700_001_800n,
        amountIn: 7n,
        amountOutMinimum: 3n,
        limitSqrtPrice: 1n,
      },
    ],
  }),
});

describe("assertSubRunListed's own-session rule (A3, A8, T1)", () => {
  const [a, b] = planGroup(members([2, 2]), groupRequest(cash(2n * WAD), [WAD, WAD]));
  const own = a!.options[0]!;
  const other = b!.options[0]!;

  it.each<[string, { to: Address; data: Hex }]>([
    [
      "names session B's UP token as collateral at A's parent",
      router("splitPosition", other.upToken, a!.ctx.parentMarket),
    ],
    [
      "names session B's underlying as collateral at A's child",
      router("splitPosition", other.underlying, own.childMarket),
    ],
    ["merges with session B's token named as collateral", router("mergePositions", other.downToken, own.childMarket)],
    ["swaps between two of A's own options", swap(own.upToken, a!.options[1]!.underlying)],
  ])("refuses a call that %s", (_, call) => {
    expect(() => assertSubRunListed({ sub: a!, tx: batch([call]) })).toThrow(UnlistedTxError);
  });

  it("accepts A's merge of its own child back to the collateral", () => {
    const tx = batch([router("mergePositions", addresses.collateral, own.childMarket)]);

    expect(() => assertSubRunListed({ sub: a!, tx })).not.toThrow();
  });
});

import type { FlowTx } from "@foresight/tx-orchestrator";
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";

import { tradeExecutorAbi } from "@/config/contracts";

import { UnlistedTxError } from "../allowed";
import { assertSubRunListed, planGroup, subRunSteps, type SubRun } from "../group";
import { ALGEBRA_ROUTER_ABI, addresses, fakeQuoter, fakeReader, WAD } from "./support/fakes";
import { cash, groupRequest, members } from "./support/group";

const ATTACKER: Address = "0x00000000000000000000000000000000000000ee";

const ROUTER_ABI = parseAbi([
  "function splitPosition(address collateralToken, address market, uint256 amount)",
  "function mergePositions(address collateralToken, address market, uint256 amount)",
]);
const APPROVE_ABI = parseAbi(["function approve(address spender, uint256 amount)"]);

/** Two sessions, A with options 1 and 2 at parent 0xa0, B with options 31 and 32 at parent 0xa1. */
function group(): { a: SubRun; b: SubRun } {
  const [a, b] = planGroup(members([2, 2]), groupRequest(cash(2n * WAD), [WAD, WAD]));
  return { a: a!, b: b! };
}

const batch = (calls: { to: Address; data: Hex }[]): FlowTx => ({
  to: addresses.executor,
  data: encodeFunctionData({ abi: tradeExecutorAbi, functionName: "batchExecute", args: [calls] }),
});

const approve = (token: Address, spender: Address = addresses.swapRouter) => ({
  to: token,
  data: encodeFunctionData({ abi: APPROVE_ABI, functionName: "approve", args: [spender, 7n] }),
});

const router = (functionName: "splitPosition" | "mergePositions", token: Address, market: Address) => ({
  to: addresses.router,
  data: encodeFunctionData({ abi: ROUTER_ABI, functionName, args: [token, market, 7n] }),
});

/** A swap as Lens signs it, paying the trade wallet, with a price limit. */
const swap = (tokenIn: Address, tokenOut: Address, to: Address = addresses.swapRouter) => ({
  to,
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

describe("planGroup's sub-runs (A3, P17)", () => {
  it("gives each sub-run its own session's parent, options and tokens", () => {
    const [memberA, memberB] = members([2, 2]);
    const { a, b } = group();

    expect(a.ctx.parentMarket).toBe(memberA!.ctx.parentMarket);
    expect(b.ctx.parentMarket).toBe(memberB!.ctx.parentMarket);
    expect(a.options.map((each) => each.childMarket)).toEqual(memberA!.options.map((each) => each.childMarket));
    expect(b.options.map((each) => each.childMarket)).toEqual(memberB!.options.map((each) => each.childMarket));

    const tokensOfB = memberB!.options.flatMap((each) => [each.underlying, each.upToken, each.downToken]);
    const tokensOfA = memberA!.options.flatMap((each) => [each.underlying, each.upToken, each.downToken]);
    expect(a.sessionTokens).toEqual(expect.arrayContaining(tokensOfA));
    expect(a.sessionTokens.some((token) => tokensOfB.includes(token))).toBe(false);
    expect(b.sessionTokens.some((token) => tokensOfA.includes(token))).toBe(false);
  });

  it("gives no two sub-runs a step id in common", () => {
    const { a, b } = group();
    const deps = { reader: fakeReader({ deployed: true }), quoter: fakeQuoter() };

    const idsOfA = subRunSteps(a, { ...a.request, optionsPerBatch: 5 }, deps).map((step) => step.id);
    const idsOfB = subRunSteps(b, { ...b.request, optionsPerBatch: 5 }, deps).map((step) => step.id);

    expect(idsOfA.length).toBeGreaterThan(0);
    expect(idsOfB.length).toBeGreaterThan(0);
    expect(new Set([...idsOfA, ...idsOfB]).size).toBe(idsOfA.length + idsOfB.length);
  });
});

describe("assertSubRunListed (A3, A8, P17)", () => {
  it("accepts sub-run A's own split, approval and swap", () => {
    const { a } = group();
    const [own] = a.options;

    const tx = batch([
      router("splitPosition", addresses.collateral, a.ctx.parentMarket),
      router("splitPosition", addresses.collateral, own!.childMarket),
      approve(own!.upToken),
      swap(own!.upToken, own!.underlying),
    ]);

    expect(() => assertSubRunListed({ sub: a, tx, from: addresses.owner })).not.toThrow();
  });

  it.each<[string, (b: SubRun) => { to: Address; data: Hex }]>([
    ["approves a token of session B", (b) => approve(b.options[0]!.upToken)],
    ["splits at session B's parent", (b) => router("splitPosition", addresses.collateral, b.ctx.parentMarket)],
    [
      "splits session B's child market",
      (b) => router("splitPosition", addresses.collateral, b.options[0]!.childMarket),
    ],
    ["merges at session B's parent", (b) => router("mergePositions", addresses.collateral, b.ctx.parentMarket)],
    [
      "merges session B's child market",
      (b) => router("mergePositions", addresses.collateral, b.options[0]!.childMarket),
    ],
  ])("refuses a sub-run A call that %s", (_, call) => {
    const { a, b } = group();

    expect(() => assertSubRunListed({ sub: a, tx: batch([call(b)]) })).toThrow(UnlistedTxError);
  });

  it.each<[string, (a: SubRun, b: SubRun) => { to: Address; data: Hex }]>([
    ["sells session B's token", (_a, b) => swap(b.options[0]!.upToken, b.options[0]!.underlying)],
    ["buys session B's token with A's underlying", (a, b) => swap(a.options[0]!.underlying, b.options[0]!.downToken)],
    ["goes through an unknown router", (a) => swap(a.options[0]!.upToken, a.options[0]!.underlying, ATTACKER)],
  ])("refuses a forged quote in sub-run A that %s", (_, call) => {
    const { a, b } = group();

    expect(() => assertSubRunListed({ sub: a, tx: batch([call(a, b)]) })).toThrow(UnlistedTxError);
  });

  it("refuses a batch that calls an unknown target", () => {
    const { a } = group();
    const tx = batch([{ to: ATTACKER, data: approve(ATTACKER).data }]);

    expect(() => assertSubRunListed({ sub: a, tx })).toThrow(UnlistedTxError);
  });
});

import type { FlowTx } from "@foresight/tx-orchestrator";
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";

import { tradeExecutorAbi } from "@/config/contracts";

import { UnlistedTxError } from "../allowed";
import { assertSubRunListed, planGroup, sliceGroup, tradeWalletDraw, type GroupMember } from "../group";
import { PredictConfigError } from "../plan";
import { addresses, WAD } from "./support/fakes";
import { cash, groupRequest, members } from "./support/group";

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

describe("sliceGroup on sessions as read (A8, P17)", () => {
  const request = groupRequest(cash(2n * WAD), [WAD, WAD]);

  it("refuses a session B read with session A's parent before any sub-run is built", () => {
    const [a, b] = members([1, 1]);
    const forged: GroupMember = { ...b!, ctx: { ...b!.ctx, parentMarket: a!.ctx.parentMarket } };

    expect(() => sliceGroup([a!, forged], request, [])).toThrow(PredictConfigError);
  });

  it("refuses a session B read with one of session A's options", () => {
    const [a, b] = members([1, 1]);
    const forged: GroupMember = { ...b!, sessionOptions: [...b!.sessionOptions, a!.sessionOptions[0]!] };

    expect(() => sliceGroup([a!, forged], request, [])).toThrow(PredictConfigError);
  });
});

describe("assertSubRunListed on the collateral a split names (A3, P17)", () => {
  it.each(["splitPosition", "mergePositions"] as const)(
    "refuses a sub-run A %s that names session B's token as the collateral at A's parent",
    (functionName) => {
      const [a, b] = planGroup(members([1, 1]), groupRequest(cash(2n * WAD), [WAD, WAD]));
      const tx = batch([router(functionName, b!.options[0]!.upToken, a!.ctx.parentMarket)]);

      expect(() => assertSubRunListed({ sub: a!, tx })).toThrow(UnlistedTxError);
    },
  );
});

describe("tradeWalletDraw", () => {
  it("counts the shown collateral and the credits past the transfer for every sub-run left", () => {
    const funding = {
      deposit: WAD,
      depositNative: false,
      collateralIn: 2n * WAD,
      collateralBefore: 3n * WAD,
      creditsFromEoa: WAD / 2n,
      creditsToSpend: WAD,
    };
    const subs = planGroup(members([1, 1, 1]), groupRequest(funding, [WAD, WAD, WAD]));

    expect(tradeWalletDraw(subs)).toEqual({ collateral: 2n * WAD, credits: WAD / 2n });
    expect(tradeWalletDraw([])).toEqual({ collateral: 0n, credits: 0n });
  });
});

import { decodeFunctionData, getAddress, isAddressEqual, type Address } from "viem";
import { describe, expect, it } from "vitest";

import { tradeExecutorAbi } from "@/config/contracts";

import { planGroupTradeWalletRedeem, type GroupRedeemMember } from "../groupPlan";
import {
  CHAIN_ID,
  innerCalls,
  member,
  openSession,
  OWNER,
  standalone,
  tradeWalletOf,
  twoWinners,
} from "./support/group";

/** The single-session planner's two-owner, malformed-input and chain-guard cases, per member of a group (D39). */

const OTHER_OWNER = getAddress("0x1a02000000000000000000000000000000000000");
const NO_REDEEM_CHAIN = 31337;

const planGroup = (members: readonly GroupRedeemMember[], chainId = CHAIN_ID, owner: Address = OWNER) =>
  planGroupTradeWalletRedeem({ chainId, owner, members });

/** The malformed member first, then last, beside a well-formed resolved member. */
const bothPositions = (bad: GroupRedeemMember) => [
  [bad, member(twoWinners(0))],
  [member(twoWinners(0)), bad],
];

describe("a group redeem for two connected accounts", () => {
  it("sends one batchExecute with no native value to each account's own trade wallet", () => {
    const members = [member(openSession(0)), member(twoWinners(1)), member(openSession(2))];
    const targets = [OWNER, OTHER_OWNER].map((owner) => {
      const plan = planGroup(members, CHAIN_ID, owner);

      expect(plan.tx).not.toBeNull();
      expect(isAddressEqual(plan.tx!.to, tradeWalletOf(owner))).toBe(true);
      expect(plan.tx!.value ?? 0n).toBe(0n);
      expect(decodeFunctionData({ abi: tradeExecutorAbi, data: plan.tx!.data! }).functionName).toBe("batchExecute");
      expect(innerCalls(plan.tx)).toEqual(innerCalls(standalone(members[1]!, owner).tx));
      return plan.tx!.to;
    });

    expect(isAddressEqual(targets[0]!, targets[1]!)).toBe(false);
  });
});

describe("a malformed resolved member in a group", () => {
  it("is refused when it holds one parent token too few, first or last", () => {
    const whole = member(twoWinners(1));
    const bad = { ...whole, parentTokens: whole.parentTokens.slice(0, -1) };
    for (const members of bothPositions(bad)) {
      expect(() => planGroup(members)).toThrow("The parent has 4 outcomes but 3 token balances.");
    }
  });

  it("is refused when a winner's child holds two token balances, first or last", () => {
    const whole = member(twoWinners(1));
    const bad = { ...whole, childTokens: { ...whole.childTokens, 1: whole.childTokens[1]!.slice(0, 2) } };
    for (const members of bothPositions(bad)) {
      expect(() => planGroup(members)).toThrow("Option 1's child needs 3 token balances.");
    }
  });

  it("is not refused for missing balances under a losing option's child", () => {
    const whole = member(twoWinners(1));
    const sparse = { ...whole, childTokens: { 0: whole.childTokens[0], 1: whole.childTokens[1] } };
    for (const members of bothPositions(sparse)) {
      expect(() => planGroup(members)).not.toThrow();
    }
  });
});

describe("a group redeem on a chain with no redeem allow list", () => {
  it("is refused when any member has resolved, wherever it sits", () => {
    for (const members of [
      [member(twoWinners(0)), member(openSession(1))],
      [member(openSession(0)), member(twoWinners(1))],
    ]) {
      expect(() => planGroup(members, NO_REDEEM_CHAIN)).toThrow(`Redeem is not available on chain ${NO_REDEEM_CHAIN}.`);
    }
  });

  it("plans no transaction and refuses nothing while every member is open", () => {
    const plan = planGroup([member(openSession(0)), member(openSession(1))], NO_REDEEM_CHAIN);

    expect(plan.tx).toBeNull();
    expect(plan.payout).toBe(0n);
    expect(plan.members.map(({ open }) => open)).toEqual([true, true]);
  });
});

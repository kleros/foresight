import fc from "fast-check";
import { isAddressEqual, type Address } from "viem";
import { describe, expect, it } from "vitest";

import { planGroupTradeWalletRedeem, type GroupRedeemMember, type GroupRedeemPlan } from "../groupPlan";
import type { RedeemHolding } from "../plan";
import {
  CHAIN_ID,
  childTokenOf,
  innerCalls,
  member,
  OPEN,
  OWNER,
  parentTokenOf,
  standalone,
  tokenUse,
  twoWinners,
  UP,
  WAD,
  type MemberSpec,
} from "./support/group";

/** R10 and R11 when members read one shared token's balance differently, or spell its address differently. */

const RUNS = { seed: 20261129, numRuns: 150 } as const;

const planGroup = (members: readonly GroupRedeemMember[]) =>
  planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members });

const both = <T>(pair: readonly [T, T]): (readonly [T, T])[] => [pair, [pair[1], pair[0]]];

function lowestReads(members: readonly GroupRedeemMember[]): Map<string, bigint> {
  const lowest = new Map<string, bigint>();
  for (const each of members) {
    const holdings = [...each.parentTokens, ...Object.values(each.childTokens).flatMap((rows) => rows ?? [])];
    for (const { token, balance } of holdings) {
      const seen = lowest.get(token.toLowerCase());
      if (seen === undefined || balance < seen) lowest.set(token.toLowerCase(), balance);
    }
  }
  return lowest;
}

const spentOf = (members: readonly GroupRedeemMember[], plan: GroupRedeemPlan, token: Address) =>
  tokenUse(members, innerCalls(plan.tx)).find((use) => isAddressEqual(use.token, token))!;

function expectWithinLowestRead(members: readonly GroupRedeemMember[], plan: GroupRedeemPlan) {
  const lowest = lowestReads(members);
  for (const { token, approved, redeemed } of tokenUse(members, innerCalls(plan.tx))) {
    const bound = lowest.get(token.toLowerCase())!;
    expect(approved, `approved ${token}`).toBeLessThanOrEqual(bound);
    expect(redeemed, `redeemed ${token}`).toBeLessThanOrEqual(bound);
  }
}

describe("a shared resolved token read as 8 by one member and 5 by the other", () => {
  const reads = (key: number, other: number, winning: bigint): MemberSpec => ({
    ...twoWinners(key),
    parentKey: other,
    childKey: other,
    parentBalances: [winning, 0n, 0n, 0n],
    childBalances: { 1: [0n, winning, 0n] },
  });

  it("plans at most the lower read of each shared token, in either member order", () => {
    for (const pair of both([member(reads(0, 0, 8n * WAD)), member(reads(1, 0, 5n * WAD))])) {
      const plan = planGroup(pair);

      expectWithinLowestRead(pair, plan);
      expect(spentOf(pair, plan, parentTokenOf(0, 0)).redeemed).toBe(5n * WAD);
      expect(spentOf(pair, plan, childTokenOf(0, 1, UP)).redeemed).toBe(5n * WAD);
    }
  });

  it("pays what the lower read pays on its own", () => {
    const low = member(reads(1, 0, 5n * WAD));
    for (const pair of both([member(reads(0, 0, 8n * WAD)), low])) {
      expect(planGroup(pair).payout).toBe(standalone(low).payout);
    }
  });

  it("plans at most an open member's lower read, in either member order", () => {
    const open: MemberSpec = { ...reads(1, 0, 5n * WAD), parent: OPEN };
    for (const pair of both([member(reads(0, 0, 8n * WAD)), member(open)])) {
      const plan = planGroup(pair);

      expectWithinLowestRead(pair, plan);
      expect(spentOf(pair, plan, parentTokenOf(0, 0)).redeemed).toBe(5n * WAD);
    }
  });
});

describe("a shared token one member names in lower case", () => {
  const lower = ({ token, balance }: RedeemHolding): RedeemHolding => ({
    token: token.toLowerCase() as Address,
    balance,
  });

  it("is redeemed once, in either member order", () => {
    const own = member(twoWinners(0));
    const named = member({ ...twoWinners(1), parentKey: 0, childKey: 0 });
    const lowered: GroupRedeemMember = {
      ...named,
      parentTokens: named.parentTokens.map(lower),
      childTokens: Object.fromEntries(
        Object.entries(named.childTokens).map(([option, rows]) => [option, rows?.map(lower)]),
      ),
    };
    for (const pair of both([own, lowered])) {
      const plan = planGroup(pair);

      expectWithinLowestRead(pair, plan);
      expect(plan.payout).toBe(standalone(own).payout);
    }
  });
});

describe("a shared unresolved child token read as 5 by one member and 0 by the other", () => {
  const waitsOn = (key: number, held: bigint): MemberSpec => ({
    ...twoWinners(key),
    childKey: 0,
    children: { ...twoWinners(key).children, 1: "unresolved" },
    childBalances: { ...twoWinners(key).childBalances, 1: [0n, held, 0n] },
  });

  it("keeps the option waiting for the member that reads a balance, in either member order", () => {
    const holds = member(waitsOn(0, 5n * WAD));
    const empty = member({ ...waitsOn(1, 0n), parentKey: 1 });
    for (const pair of both([holds, empty])) {
      const plan = planGroup(pair);
      const of = (each: GroupRedeemMember) => plan.members.find(({ sessionId }) => sessionId === each.sessionId)!;

      expect(of(holds).waiting).toEqual([1]);
      expect(of(empty).waiting).toEqual([]);
      expect(spentOf(pair, plan, childTokenOf(0, 1, UP))).toMatchObject({ approved: 0n, redeemed: 0n });
    }
  });
});

const balance = fc.oneof(fc.constant(0n), fc.bigInt({ min: 1n, max: 1000n }), fc.bigInt({ min: 1n, max: 10n ** 22n }));
const row = (length: number) => fc.array(balance, { minLength: length, maxLength: length });

describe("two members sharing every token, each with its own reads", () => {
  it("never plans more of a token than its lowest read, over generated reads", () => {
    fc.assert(
      fc.property(row(4), row(9), row(4), row(9), (parentA, childA, parentB, childB) => {
        const rows = (child: bigint[]) => ({ 0: child.slice(0, 3), 1: child.slice(3, 6), 2: child.slice(6, 9) });
        const a: MemberSpec = { ...twoWinners(0), parentBalances: parentA, childBalances: rows(childA) };
        const b: MemberSpec = {
          ...twoWinners(1),
          parentKey: 0,
          childKey: 0,
          parentBalances: parentB,
          childBalances: rows(childB),
        };
        const members = [member(a), member(b)];
        expectWithinLowestRead(members, planGroup(members));
      }),
      RUNS,
    );
  });
});

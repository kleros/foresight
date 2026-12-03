import fc from "fast-check";
import { decodeFunctionData, isAddressEqual } from "viem";
import { describe, expect, it } from "vitest";

import { tradeExecutorAbi } from "@/config/contracts";

import { planGroupTradeWalletRedeem, type GroupRedeemMember } from "../groupPlan";
import { redeemBatchDepartures, type RedeemScope } from "../tradeWalletBatchAllowed";
import {
  CHAIN_ID,
  innerCalls,
  member,
  openSession,
  OWNER,
  standalone,
  tradeWalletOf,
  twoWinners,
  WAD,
  type MemberSpec,
} from "./support/group";

/** A4: one batch per member, each kept to the single-session guard (R8) against that member's own scope. */

const RUNS = { seed: 20261130, numRuns: 100 } as const;

const planGroup = (members: readonly GroupRedeemMember[]) =>
  planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members });

/** The member's markets and tokens, as `fetchRedeemScope` reads them on-chain for its session. */
function scopeOf(each: GroupRedeemMember): RedeemScope {
  const children: RedeemScope["children"] = {};
  for (const [option, holdings] of Object.entries(each.childTokens)) {
    const child = each.resolution.children[Number(option)];
    if (child?.deployed && holdings)
      children[Number(option)] = { market: child.market, tokens: holdings.map((h) => h.token) };
  }
  return {
    collateral: each.collateral,
    parentMarket: each.parentMarket,
    parentTokens: each.parentTokens.map(({ token }) => token),
    children,
  };
}

const departures = (tx: Parameters<typeof redeemBatchDepartures>[0]["tx"], scope: RedeemScope) =>
  redeemBatchDepartures({ tx, chainId: CHAIN_ID, account: OWNER, scope });

/** A member of `twoWinners` shape, resolved or open, holding any of its tokens scaled by `scale`. */
const memberOf = (key: number) =>
  fc
    .record({ resolved: fc.boolean(), scale: fc.bigInt({ min: 0n, max: 3n }) })
    .map(({ resolved, scale }): MemberSpec => {
      const base = resolved ? twoWinners(key) : openSession(key);
      return {
        ...base,
        parentBalances: base.parentBalances.map((balance) => balance * scale),
        childBalances: Object.fromEntries(
          Object.entries(base.childBalances).map(([option, row]) => [option, row!.map((balance) => balance * scale)]),
        ),
      };
    });

describe("a group redeem's batch per member", () => {
  it("splits the group's calls into one batch per member, in member order, adding up to the one batch", () => {
    fc.assert(
      fc.property(fc.tuple(memberOf(0), memberOf(1), memberOf(2)), (specs) => {
        const members = specs.map(member);
        const plan = planGroup(members);

        expect(plan.members.flatMap(({ tx }) => innerCalls(tx))).toEqual(innerCalls(plan.tx));
        for (const [position, each] of plan.members.entries()) {
          expect(each.tx === null, `member ${position}`).toBe(innerCalls(each.tx).length === 0);
          if (each.open) expect(each.tx).toBeNull();
        }
      }),
      RUNS,
    );
  });

  it("sends each member's batch to the owner's trade wallet as a batchExecute with no native value", () => {
    const plan = planGroup([member(twoWinners(0)), member(openSession(1)), member(twoWinners(2))]);

    for (const position of [0, 2]) {
      const tx = plan.members[position]!.tx!;
      expect(isAddressEqual(tx.to, tradeWalletOf(OWNER))).toBe(true);
      expect(tx.value ?? 0n).toBe(0n);
      expect(decodeFunctionData({ abi: tradeExecutorAbi, data: tx.data! }).functionName).toBe("batchExecute");
    }
    expect(plan.members[1]!.tx).toBeNull();
  });

  it("plans each member's batch as the single-session planner plans that member alone, where no token is shared", () => {
    const members = [member(twoWinners(0)), member(twoWinners(1)), member(openSession(2))];
    const plan = planGroup(members);

    members.forEach((each, position) => {
      const alone = standalone(each);
      expect(plan.members[position]!.tx).toEqual(alone.tx);
      expect(plan.members[position]!.payout).toBe(alone.payout);
    });
  });

  it("keeps each member's batch to the guard against its own markets, and departs against another member's", () => {
    const members = [member(twoWinners(0)), member(twoWinners(1))];
    const plan = planGroup(members);
    const [first, second] = plan.members.map(({ tx }) => tx!);

    expect(departures(first!, scopeOf(members[0]!))).toEqual([]);
    expect(departures(second!, scopeOf(members[1]!))).toEqual([]);
    expect(departures(first!, scopeOf(members[1]!))).not.toEqual([]);
    expect(departures(second!, scopeOf(members[0]!))).not.toEqual([]);
  });

  it("gives a shared token's budget to the first member only, so the later batch redeems none of it", () => {
    const shared: MemberSpec = { ...twoWinners(1), parentKey: 0 };
    const members = [member(twoWinners(0)), member(shared)];
    const plan = planGroup(members);

    const parentRedeemedBy = (position: number) =>
      innerCalls(plan.members[position]!.tx).filter((call) =>
        isAddressEqual(call.to, members[0]!.parentTokens[0]!.token),
      );
    expect(parentRedeemedBy(0).length).toBeGreaterThan(0);
    expect(parentRedeemedBy(1)).toEqual([]);
    expect(plan.members[0]!.payout).toBeGreaterThan(5n * WAD);
  });
});

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { planGroupTradeWalletRedeem, type GroupRedeemMember } from "../groupPlan";
import { CHAIN_ID, innerCalls, member, OWNER, tokenUse, twoWinners, WAD, type MemberSpec } from "./support/group";

/** R11 when two members read different balances for one shared token contract. */

const planGroup = (members: readonly GroupRedeemMember[]) =>
  planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members });

const lowestReads = (members: readonly GroupRedeemMember[]) => {
  const lowest = new Map<string, bigint>();
  for (const each of members) {
    for (const { token, balance } of [
      ...each.parentTokens,
      ...Object.values(each.childTokens).flatMap((rows) => rows ?? []),
    ]) {
      const key = token.toLowerCase();
      const seen = lowest.get(key);
      if (seen === undefined || balance < seen) lowest.set(key, balance);
    }
  }
  return lowest;
};

const expectWithinLowestRead = (members: readonly GroupRedeemMember[]) => {
  const lowest = lowestReads(members);
  for (const use of tokenUse(members, innerCalls(planGroup(members).tx))) {
    const bound = lowest.get(use.token.toLowerCase())!;
    expect(use.approved, `approved ${use.token}`).toBeLessThanOrEqual(bound);
    expect(use.redeemed, `redeemed ${use.token}`).toBeLessThanOrEqual(bound);
  }
};

const withParentRead = (spec: MemberSpec, read: bigint): MemberSpec => ({
  ...spec,
  parentBalances: [read, ...spec.parentBalances.slice(1)],
});

describe("a shared token whose balance two members read differently", () => {
  it("plans no more than the lower read of a shared parent token, in either order", () => {
    const high = withParentRead(twoWinners(0), 8n * WAD);
    const low = withParentRead({ ...twoWinners(1), parentKey: 0 }, 5n * WAD);
    for (const members of [
      [member(high), member(low)],
      [member({ ...low, key: 0, parentKey: undefined }), member({ ...high, key: 1, parentKey: 0 })],
    ]) {
      const use = tokenUse(members, innerCalls(planGroup(members).tx)).find(
        ({ token }) => token === members[0]!.parentTokens[0]!.token,
      )!;
      expect(use.redeemed).toBe(5n * WAD);
      expect(use.approved).toBe(5n * WAD);
    }
  });

  it("plans no more than the lowest read of each shared token, over generated reads", () => {
    const read = fc.bigInt({ min: 0n, max: 10n ** 22n });
    const reads = fc.tuple(
      fc.array(read, { minLength: 4, maxLength: 4 }),
      fc.array(read, { minLength: 9, maxLength: 9 }),
    );
    fc.assert(
      fc.property(reads, reads, ([parentA, childA], [parentB, childB]) => {
        const rows = (flat: bigint[]) => ({ 0: flat.slice(0, 3), 1: flat.slice(3, 6), 2: flat.slice(6, 9) });
        const a: MemberSpec = { ...twoWinners(0), parentBalances: parentA, childBalances: rows(childA) };
        const b: MemberSpec = {
          ...twoWinners(1),
          parentKey: 0,
          childKey: 0,
          parentBalances: parentB,
          childBalances: rows(childB),
        };
        expectWithinLowestRead([member(a), member(b)]);
      }),
      { seed: 20261128, numRuns: 150 },
    );
  });
});

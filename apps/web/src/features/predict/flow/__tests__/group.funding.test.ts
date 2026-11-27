import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { adjustShares, GroupSharesError, planGroup, sliceGroup, splitShares } from "../group";
import { PredictConfigError } from "../plan";
import { WAD } from "./support/fakes";
import { cash, groupRequest, members, sum } from "./support/group";

describe("planGroup's funding", () => {
  it("refuses an xDAI deposit, whose mint is known only once it lands", () => {
    const funding = { ...cash(2n * WAD), depositNative: true };

    expect(() => planGroup(members([1, 1]), groupRequest(funding, [WAD, WAD]))).toThrow(PredictConfigError);
  });

  it("refuses an amount past the deposit and the trade wallet's collateral", () => {
    const funding = { ...cash(2n * WAD), deposit: WAD };

    expect(() => planGroup(members([1, 1]), groupRequest(funding, [WAD, WAD]))).toThrow(PredictConfigError);
  });
});

describe("sliceGroup past a session that ended before signing", () => {
  const funding = {
    deposit: 3n * WAD,
    depositNative: false,
    collateralIn: 3n * WAD,
    collateralBefore: 0n,
    creditsFromEoa: WAD,
    creditsToSpend: WAD,
  };
  const request = groupRequest(funding, [WAD, WAD, 2n * WAD]);

  it("hands the deposit and the credits to the next session, and keeps every share", () => {
    const before = planGroup(members([1, 1, 1]), request);
    const after = sliceGroup(members([1, 1, 1]), request, ["session-0"]);

    expect(before.map((sub) => [sub.request.deposit, sub.request.creditsToSpend])).toEqual([
      [3n * WAD, WAD],
      [0n, 0n],
      [0n, 0n],
    ]);
    expect(after.map((sub) => [sub.request.deposit, sub.request.creditsToSpend, sub.request.creditsFromEoa])).toEqual([
      [0n, 0n, 0n],
      [3n * WAD, WAD, WAD],
      [0n, 0n, 0n],
    ]);
    expect(after.map((sub) => sub.share)).toEqual(before.map((sub) => sub.share));
    const running = after.filter((sub) => sub.sessionId !== "session-0");
    expect(sum(running.map((sub) => sub.request.collateralIn + sub.request.creditsToSpend))).toBe(3n * WAD);
  });
});

describe("adjustShares, for any edits", () => {
  it("keeps every edit, derives the last so they sum to T, or refuses", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 24n }),
        fc.array(fc.nat({ max: 5 }), { minLength: 1, maxLength: 5 }),
        fc.array(fc.bigInt({ min: 0n, max: 10n ** 24n }), { minLength: 4, maxLength: 4 }),
        (total, moved, pool) => {
          const edits = pool.slice(0, moved.length - 1);
          let shares: bigint[];
          try {
            shares = adjustShares(total, moved, edits);
          } catch (error) {
            expect(error).toBeInstanceOf(GroupSharesError);
            return;
          }
          expect(shares.slice(0, -1)).toEqual(edits);
          expect(sum(shares)).toBe(total);
          expect(shares.every((share) => share >= 0n)).toBe(true);
          expect(shares.every((share, index) => share === 0n || moved[index]! > 0)).toBe(true);
        },
      ),
    );
  });
});

describe("sliceGroup past any sessions that ended before signing", () => {
  it("moves the deposit and the credits to one later session, and spends no more than shown", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10n ** 24n }),
        fc.bigInt({ min: 0n, max: 10n ** 24n }),
        fc.array(fc.nat({ max: 6 }), { minLength: 1, maxLength: 5 }),
        fc.nat({ max: 5 }),
        (cashIn, credits, moved, skip) => {
          fc.pre(moved.some((count) => count > 0));
          const funding = {
            deposit: cashIn,
            depositNative: false,
            collateralIn: cashIn,
            collateralBefore: 0n,
            creditsFromEoa: credits,
            creditsToSpend: credits,
          };
          const request = groupRequest(funding, splitShares(cashIn + credits, moved));
          const group = members(moved);
          const funded = request.shares.flatMap((share, index) => (share > 0n ? [group[index]!.sessionId] : []));
          const skipped = funded.slice(0, skip);
          let subs;
          try {
            subs = sliceGroup(group, request, skipped);
          } catch (error) {
            expect(error).toBeInstanceOf(GroupSharesError);
            return;
          }
          const running = subs.filter((sub) => !skipped.includes(sub.sessionId));
          const ended = subs.filter((sub) => skipped.includes(sub.sessionId));
          expect(subs.map((sub) => sub.share)).toEqual(request.shares.filter((share) => share > 0n));
          expect(ended.every((sub) => sub.request.deposit === 0n && sub.request.creditsToSpend === 0n)).toBe(true);
          expect(ended.every((sub) => sub.request.creditsFromEoa === 0n)).toBe(true);
          expect(subs.filter((sub) => sub.request.deposit > 0n).length).toBeLessThanOrEqual(1);
          expect(running[0]?.request.deposit ?? 0n).toBe(running.length > 0 ? cashIn : 0n);
          expect(subs.filter((sub) => sub.request.creditsToSpend > 0n).length).toBeLessThanOrEqual(1);
          expect(sum(subs.map((sub) => sub.request.creditsToSpend))).toBe(credits);
          expect(sum(running.map((sub) => sub.request.collateralIn))).toBeLessThanOrEqual(cashIn);
        },
      ),
    );
  });
});

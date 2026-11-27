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

  it("hands the deposit and the credits transfer to the next session, and no other spends its credits", () => {
    const before = planGroup(members([1, 1, 1]), request);
    const after = sliceGroup(members([1, 1, 1]), request, ["session-0"]);

    expect(before.map((sub) => [sub.request.deposit, sub.request.creditsToSpend, sub.request.creditsFromEoa])).toEqual([
      [3n * WAD, WAD, WAD],
      [0n, 0n, 0n],
      [0n, 0n, 0n],
    ]);
    expect(after.map((sub) => [sub.request.deposit, sub.request.creditsToSpend, sub.request.creditsFromEoa])).toEqual([
      [0n, WAD, 0n],
      [3n * WAD, 0n, WAD],
      [0n, 0n, 0n],
    ]);
    expect(after.map((sub) => sub.share)).toEqual(before.map((sub) => sub.share));
    const running = after.filter((sub) => sub.sessionId !== "session-0");
    expect(sum(running.map((sub) => sub.request.collateralIn + sub.request.creditsToSpend))).toBe(3n * WAD);
  });
});

describe("planGroup's credits, filling the shares in order (A4, P18)", () => {
  it("spends 100 credits over three shares of 50 as 50 + 50 + 0, with one transfer of 100", () => {
    const funding = {
      deposit: 50n * WAD,
      depositNative: false,
      collateralIn: 50n * WAD,
      collateralBefore: 0n,
      creditsFromEoa: 100n * WAD,
      creditsToSpend: 100n * WAD,
    };
    const subs = planGroup(members([1, 1, 1]), groupRequest(funding, splitShares(150n * WAD, [1, 1, 1])));

    expect(subs.map((sub) => sub.share)).toEqual([50n * WAD, 50n * WAD, 50n * WAD]);
    expect(subs.map((sub) => sub.request.creditsToSpend)).toEqual([50n * WAD, 50n * WAD, 0n]);
    expect(subs.map((sub) => sub.request.collateralIn)).toEqual([0n, 0n, 50n * WAD]);
    expect(subs.map((sub) => sub.request.creditsFromEoa)).toEqual([100n * WAD, 0n, 0n]);
    expect(subs.map((sub) => sub.request.deposit)).toEqual([50n * WAD, 0n, 0n]);
    expect(sum(subs.map((sub) => sub.request.creditsToSpend))).toBeLessThanOrEqual(100n * WAD);
  });

  it("moves the credits once, with the payer, when a credited session is not the payer", () => {
    const funding = {
      deposit: 2n * WAD,
      depositNative: false,
      collateralIn: 2n * WAD,
      collateralBefore: 0n,
      creditsFromEoa: WAD,
      creditsToSpend: WAD,
    };
    const subs = planGroup(members([1, 1, 1]), groupRequest(funding, [WAD / 2n, 2n * WAD, WAD / 2n]));

    expect(subs.map((sub) => sub.request.creditsToSpend)).toEqual([WAD / 2n, WAD / 2n, 0n]);
    expect(subs.map((sub) => sub.request.creditsFromEoa)).toEqual([WAD, 0n, 0n]);
    expect(subs.map((sub) => sub.request.deposit)).toEqual([2n * WAD, 0n, 0n]);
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
  it("moves the deposit and the credits transfer to one later session, and spends no more than shown", () => {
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
          const unskipped = planGroup(group, request);
          const subs = sliceGroup(group, request, skipped);
          const running = subs.filter((sub) => !skipped.includes(sub.sessionId));
          const ended = subs.filter((sub) => skipped.includes(sub.sessionId));
          expect(subs.map((sub) => sub.share)).toEqual(request.shares.filter((share) => share > 0n));
          expect(ended.every((sub) => sub.request.deposit === 0n && sub.request.creditsFromEoa === 0n)).toBe(true);
          expect(subs.filter((sub) => sub.request.deposit > 0n).length).toBeLessThanOrEqual(1);
          expect(running[0]?.request.deposit ?? 0n).toBe(running.length > 0 ? cashIn : 0n);
          expect(subs.filter((sub) => sub.request.creditsFromEoa > 0n).every((sub) => sub === running[0])).toBe(true);
          // a skipped session's credits are taken by no later one
          expect(subs.map((sub) => sub.request.creditsToSpend)).toEqual(
            unskipped.map((sub) => sub.request.creditsToSpend),
          );
          expect(sum(subs.map((sub) => sub.request.creditsToSpend))).toBe(credits);
          expect(sum(running.map((sub) => sub.request.collateralIn))).toBeLessThanOrEqual(cashIn);
        },
      ),
    );
  });
});

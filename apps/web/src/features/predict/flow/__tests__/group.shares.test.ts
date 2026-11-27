import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { adjustShares, GroupSharesError, planGroup, splitShares, type GroupFunding, type SubRun } from "../group";
import { WAD } from "./support/fakes";
import { cash, groupRequest as request, members, sum } from "./support/group";

/** Shares of the sessions with a moved event, in order, and of those without. */
function byTouched(shares: readonly bigint[], moved: readonly number[]) {
  return {
    touched: shares.filter((_, index) => moved[index]! > 0),
    untouched: shares.filter((_, index) => moved[index] === 0),
  };
}

/** True when `touched` is k - 1 shares of `T / k` and one of `T / k` plus the remainder, in any order. */
function equalWithOneRemainder(touched: readonly bigint[], total: bigint): boolean {
  const k = BigInt(touched.length);
  const each = total / k;
  const remainder = total % k;
  const sorted = [...touched].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sorted.slice(0, -1).every((share) => share === each) && sorted.at(-1) === each + remainder;
}

describe("splitShares (A1, P16)", () => {
  it.each([
    ["5 / 10 / 4", [5, 10, 4], 300n * WAD],
    ["5 / 10 / 4, with a remainder", [5, 10, 4], 300n * WAD + 2n],
    ["1 / 26 / 0", [1, 26, 0], 100n * WAD],
    ["1 / 26 / 0, with a remainder", [1, 26, 0], 100n * WAD + 1n],
    ["0 / 7 / 0", [0, 7, 0], 9n * WAD],
  ])("gives each session with a moved event T / k and one the remainder, for %s", (_, moved, total) => {
    const shares = splitShares(total, moved);

    expect(shares).toHaveLength(moved.length);
    expect(sum(shares)).toBe(total);
    const { touched, untouched } = byTouched(shares, moved);
    expect(untouched.every((share) => share === 0n)).toBe(true);
    expect(equalWithOneRemainder(touched, total)).toBe(true);
  });

  it("gives 100 / 100 / 100 for 300 over 5 / 10 / 4", () => {
    expect(splitShares(300n * WAD, [5, 10, 4])).toEqual([100n * WAD, 100n * WAD, 100n * WAD]);
  });

  it("gives 50 / 50 / 0 for 100 over 1 / 26 / 0", () => {
    expect(splitShares(100n * WAD, [1, 26, 0])).toEqual([50n * WAD, 50n * WAD, 0n]);
  });

  it.each([
    ["0 / 0 / 0", [0, 0, 0]],
    ["no sessions", []],
  ])("refuses %s before dividing", (_, moved) => {
    expect(() => splitShares(300n * WAD, moved)).toThrow(GroupSharesError);
    expect(() => splitShares(0n, moved)).toThrow(GroupSharesError);
  });

  it.each([
    ["1 wei", 1n],
    ["k - 1 wei", 2n],
  ])("puts a tiny T of %s whole where the division leaves it, summing to T", (_, total) => {
    const moved = [5, 10, 4];
    const shares = splitShares(total, moved);

    expect(sum(shares)).toBe(total);
    expect(shares.every((share) => share >= 0n)).toBe(true);
    // T / 3 is 0, so one session takes all of T and the others none
    expect(shares.filter((share) => share > 0n)).toEqual([total]);
  });

  it("holds the share rule for any T and any moved counts", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10n ** 30n }),
        fc.array(fc.nat({ max: 30 }), { minLength: 1, maxLength: 6 }),
        (total, moved) => {
          if (moved.every((count) => count === 0)) {
            expect(() => splitShares(total, moved)).toThrow(GroupSharesError);
            return;
          }
          const shares = splitShares(total, moved);
          expect(shares).toHaveLength(moved.length);
          expect(sum(shares)).toBe(total);
          const { touched, untouched } = byTouched(shares, moved);
          expect(untouched.every((share) => share === 0n)).toBe(true);
          expect(equalWithOneRemainder(touched, total)).toBe(true);
        },
      ),
    );
  });
});

describe("adjustShares (A2, P16)", () => {
  it("takes every share but the last as edited and derives the last", () => {
    expect(adjustShares(3n * WAD, [5, 10, 4], [WAD, (3n * WAD) / 2n])).toEqual([WAD, (3n * WAD) / 2n, WAD / 2n]);
  });

  it("accepts a zero share for a session with no moved event", () => {
    expect(adjustShares(3n * WAD, [5, 0, 4], [WAD, 0n])).toEqual([WAD, 0n, 2n * WAD]);
  });

  it.each([
    ["an edited session", [5, 0, 4], [WAD, 1n]],
    ["an edited session, the first", [0, 3, 4], [1n, WAD]],
    ["the derived last session", [5, 4, 0], [WAD, WAD]],
  ])("refuses a positive share for %s with no moved event", (_, moved, edits) => {
    expect(() => adjustShares(3n * WAD, moved, edits)).toThrow(GroupSharesError);
  });

  it("refuses edits that leave the derived last share below zero", () => {
    expect(() => adjustShares(3n * WAD, [5, 10, 4], [2n * WAD, 2n * WAD])).toThrow(GroupSharesError);
  });
});

/** The sub-runs of the members that carry a share. */
const funded = (subs: readonly SubRun[]) => subs.filter((sub) => sub.share > 0n);

describe("planGroup's funding slices (A4, P18)", () => {
  const credited: GroupFunding = {
    deposit: 200n * WAD,
    depositNative: false,
    collateralIn: 200n * WAD,
    collateralBefore: 0n,
    creditsFromEoa: 100n * WAD,
    creditsToSpend: 100n * WAD,
  };

  it("spends 100 credits across three sessions once, whole in one session", () => {
    const moved = [5, 10, 4];
    const shares = splitShares(300n * WAD, moved);
    const subs = planGroup(members(moved), request(credited, shares));

    const spending = subs.filter((sub) => sub.request.creditsToSpend > 0n);
    expect(spending).toHaveLength(1);
    expect(spending[0]!.request.creditsToSpend).toBe(100n * WAD);
    expect(sum(subs.map((sub) => sub.request.creditsToSpend))).toBe(100n * WAD);

    const moving = subs.filter((sub) => sub.request.creditsFromEoa > 0n);
    expect(moving.length).toBeLessThanOrEqual(1);
    expect(sum(subs.map((sub) => sub.request.creditsFromEoa))).toBe(100n * WAD);
  });

  it("gives each sub-run its share as cash and credits, and the cash once", () => {
    const moved = [5, 10, 4];
    const shares = splitShares(300n * WAD, moved);
    const subs = planGroup(members(moved), request(credited, shares));

    expect(funded(subs).map((sub) => sub.sessionId)).toEqual(["session-0", "session-1", "session-2"]);
    for (const sub of subs) expect(sub.request.collateralIn + sub.request.creditsToSpend).toBe(sub.share);
    expect(sum(subs.map((sub) => sub.request.collateralIn))).toBe(200n * WAD);
    expect(subs.filter((sub) => sub.request.deposit > 0n).length).toBeLessThanOrEqual(1);
    expect(sum(subs.map((sub) => sub.request.deposit))).toBeLessThanOrEqual(credited.deposit);
  });

  it("gives a session with no moved event no money", () => {
    const moved = [1, 26, 0];
    const subs = planGroup(members(moved), request(cash(100n * WAD), splitShares(100n * WAD, moved)));

    const idle = subs.find((sub) => sub.sessionId === "session-2");
    if (idle) {
      expect(idle.share).toBe(0n);
      expect(idle.request.collateralIn).toBe(0n);
      expect(idle.request.creditsToSpend).toBe(0n);
      expect(idle.request.deposit).toBe(0n);
    }
    expect(sum(subs.map((sub) => sub.request.collateralIn))).toBe(100n * WAD);
  });

  it("refuses shares that sum past what the popup showed", () => {
    const moved = [5, 10, 4];
    const over = [100n * WAD, 100n * WAD, 100n * WAD + 1n];

    expect(() => planGroup(members(moved), request(cash(300n * WAD), over))).toThrow(GroupSharesError);
  });

  it("refuses a positive share for a session with no moved event", () => {
    const moved = [5, 0, 4];
    const shares = [100n * WAD, 1n, 100n * WAD - 1n];

    expect(() => planGroup(members(moved), request(cash(200n * WAD), shares))).toThrow(GroupSharesError);
  });

  it("never spends more credits or cash than the popup showed, for any amounts", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 24n }),
        fc.bigInt({ min: 0n, max: 10n ** 24n }),
        fc.array(fc.nat({ max: 12 }), { minLength: 1, maxLength: 4 }),
        (collateralIn, credits, moved) => {
          fc.pre(moved.some((count) => count > 0) && collateralIn + credits > 0n);
          const funding: GroupFunding = {
            deposit: collateralIn,
            depositNative: false,
            collateralIn,
            collateralBefore: 0n,
            creditsFromEoa: credits,
            creditsToSpend: credits,
          };
          let subs: SubRun[];
          try {
            subs = planGroup(members(moved), request(funding, splitShares(collateralIn + credits, moved)));
          } catch (error) {
            // only a GroupSharesError refusal may throw
            expect(error).toBeInstanceOf(GroupSharesError);
            return;
          }
          expect(subs.filter((sub) => sub.request.creditsFromEoa > 0n).length).toBeLessThanOrEqual(1);
          for (const [index, sub] of subs.entries()) {
            if (sub.request.creditsToSpend === 0n) continue;
            const earlier = subs.slice(0, index);
            expect(earlier.every((each) => each.request.creditsToSpend === each.share)).toBe(true);
          }
          expect(sum(subs.map((sub) => sub.request.creditsToSpend))).toBeLessThanOrEqual(credits);
          expect(sum(subs.map((sub) => sub.request.creditsFromEoa))).toBeLessThanOrEqual(credits);
          expect(sum(subs.map((sub) => sub.request.collateralIn))).toBeLessThanOrEqual(collateralIn);
          expect(subs.filter((sub) => sub.request.deposit > 0n).length).toBeLessThanOrEqual(1);
          expect(sum(subs.map((sub) => sub.request.deposit))).toBeLessThanOrEqual(collateralIn);
          for (const sub of subs) expect(sub.request.collateralIn + sub.request.creditsToSpend).toBe(sub.share);
        },
      ),
    );
  });
});

import { describe, expect, it } from "vitest";

import { planGroup, sliceGroup } from "../group";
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

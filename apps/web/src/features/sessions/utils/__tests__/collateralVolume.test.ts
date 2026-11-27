import { parseEther } from "viem";
import { describe, expect, it } from "vitest";

import { GATEWAY } from "@/testing/fixtures";

import { collateralVolume } from "../collateralVolume";
import { toSessionDetail } from "../toSessionDetail";
import { sessionChildRow, sessionDetailColumns } from "./fixtures";

const session = toSessionDetail({ ...sessionDetailColumns, children: [sessionChildRow()] }, GATEWAY);

describe("collateralVolume", () => {
  it("counts an outcome token as one Nth of the collateral", () => {
    // 92000.5 summed over 2 outcomes.
    expect(collateralVolume(session, parseEther("92000.5"))).toBe(46000.25);
  });

  it("counts an outcome token as one third of the collateral where the decision has three outcomes", () => {
    const three = toSessionDetail(
      { ...sessionDetailColumns, outcomeCount: "3", children: [sessionChildRow()] },
      GATEWAY,
    );

    // 92001 summed over 3 outcomes.
    expect(collateralVolume(three, parseEther("92001"))).toBe(30667);
  });

  it("converts the full amount below a cent, not a rounded one", () => {
    expect(collateralVolume(session, parseEther("0.004"))).toBeCloseTo(0.002, 12);
  });

  it("falls back to 18 decimals where the collateral read failed", () => {
    const blind = toSessionDetail(
      { ...sessionDetailColumns, collateralDecimals: null, children: [sessionChildRow()] },
      GATEWAY,
    );

    expect(collateralVolume(blind, parseEther("92000.5"))).toBe(46000.25);
  });

  it("reports nothing for a session without outcomes", () => {
    const empty = toSessionDetail({ ...sessionDetailColumns, outcomeCount: "0", children: [] }, GATEWAY);

    expect(collateralVolume(empty, parseEther("1"))).toBeNull();
  });
});

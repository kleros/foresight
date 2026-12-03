import { describe, expect, it } from "vitest";

import { branchColor, getReadableTextColor, isLegibleBranchColor, nextBranchColor } from "../branchColor";

/** More branches than any wizard flow reaches, to cover the whole hue wheel. */
const LONG_SESSION = 200;

describe("isLegibleBranchColor", () => {
  it("accepts a saturated mid-tone", () => {
    expect(isLegibleBranchColor("#9013fe")).toBe(true);
  });

  it("rejects white", () => {
    expect(isLegibleBranchColor("#ffffff")).toBe(false);
  });

  it("rejects a near-black", () => {
    expect(isLegibleBranchColor("#1b003f")).toBe(false);
  });

  it("rejects anything that is not #rrggbb", () => {
    expect(isLegibleBranchColor("#fff")).toBe(false);
    expect(isLegibleBranchColor("9013fe")).toBe(false);
    expect(isLegibleBranchColor("#zzzzzz")).toBe(false);
  });
});

describe("getReadableTextColor", () => {
  it("puts black text on a light background", () => {
    expect(getReadableTextColor("#ffffff")).toBe("#000000");
  });

  it("puts white text on a dark background", () => {
    expect(getReadableTextColor("#000000")).toBe("#FFFFFF");
  });

  it("keeps white on a dark colour", () => {
    expect(getReadableTextColor("#7e1bd4")).toBe("#FFFFFF");
  });

  it("keeps white on a middle colour", () => {
    // BT.601 luma of #009aff is 0.47
    expect(getReadableTextColor("#009aff")).toBe("#FFFFFF");
  });

  it("puts black text on a light colour", () => {
    // BT.601 luma of #e5a50a is 0.66
    expect(getReadableTextColor("#e5a50a")).toBe("#000000");
  });

  it("gives every generated branch colour white text", () => {
    for (let index = 0; index < LONG_SESSION; index++) {
      expect(getReadableTextColor(branchColor(index))).toBe("#FFFFFF");
    }
  });
});

describe("branchColor", () => {
  it("returns the same colour for the same index", () => {
    expect(branchColor(7)).toBe(branchColor(7));
  });

  it("returns a legible colour at every index", () => {
    for (let index = 0; index < LONG_SESSION; index++) {
      expect(isLegibleBranchColor(branchColor(index))).toBe(true);
    }
  });

  it("returns a distinct colour at every index", () => {
    const colors = Array.from({ length: LONG_SESSION }, (_, index) => branchColor(index));

    expect(new Set(colors).size).toBe(LONG_SESSION);
  });
});

describe("nextBranchColor", () => {
  it("returns the first colour when none are taken", () => {
    expect(nextBranchColor([])).toBe(branchColor(0));
  });

  it("skips the colours already taken", () => {
    expect(nextBranchColor([branchColor(0), branchColor(1)])).toBe(branchColor(2));
  });

  it("continues the sequence when the taken colours are not in order", () => {
    expect(nextBranchColor([branchColor(1), branchColor(2)])).toBe(branchColor(0));
  });

  it("returns a legible colour however many are taken", () => {
    const taken = Array.from({ length: LONG_SESSION }, (_, index) => branchColor(index));

    expect(isLegibleBranchColor(nextBranchColor(taken))).toBe(true);
  });
});

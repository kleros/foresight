import { describe, expect, it } from "vitest";

import { shortenName, withAlpha, rightOffsetFor, widenRange } from "../chartDisplay";

describe("shortenName", () => {
  it("keeps a name of sixteen characters", () => {
    expect(shortenName("exactly sixteen.")).toBe("exactly sixteen.");
  });

  it("caps a longer name at twelve characters plus an ellipsis", () => {
    expect(shortenName("seventeen chars!!")).toBe("seventeen ch...");
  });
});

describe("withAlpha", () => {
  it("turns a hex colour into an rgba with the given alpha", () => {
    expect(withAlpha("#009aff", 0.2)).toBe("rgba(0, 154, 255, 0.2)");
  });
});

const PERCENT = { lowerBound: 0, upperBound: 100 };

describe("a chart with little history", () => {
  it("leaves a quarter of its bars empty on the right, from one to 25", () => {
    expect(rightOffsetFor(0)).toBe(1);
    expect(rightOffsetFor(3)).toBe(1);
    expect(rightOffsetFor(40)).toBe(10);
    expect(rightOffsetFor(500)).toBe(25);
  });

  it("shows lines a hair apart as one level, not at the top and bottom", () => {
    expect(widenRange({ minValue: 49.99, maxValue: 50.01 }, PERCENT)).toEqual({ minValue: 40, maxValue: 60 });
  });

  it("keeps a range already wide enough", () => {
    const range = { minValue: 20, maxValue: 70 };
    expect(widenRange(range, PERCENT)).toBe(range);
  });

  it("stays inside the option's bounds near either end", () => {
    expect(widenRange({ minValue: 1, maxValue: 2 }, PERCENT)).toEqual({ minValue: 0, maxValue: 20 });
    expect(widenRange({ minValue: 99, maxValue: 100 }, PERCENT)).toEqual({ minValue: 80, maxValue: 100 });
  });
});

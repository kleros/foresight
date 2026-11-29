// @vitest-environment node
import { describe, expect, it } from "vitest";

import { DECISION_PRICE_DIGITS, decisionRows, formatDecisionPrice, type DecisionMember } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

const prices = (values: number[], skip: number[] = []) =>
  values.flatMap((price, outcomeIndex) =>
    skip.includes(outcomeIndex) ? [] : [{ outcomeIndex, price, liquidity: 1n }],
  );

describe("decisionRows on a 27-event and a 24-event session where the 24-event session prices higher", () => {
  const first: DecisionMember = {
    session: groupSession("13", 27),
    status: "trading",
    prices: prices(Array.from({ length: 27 }, (_, index) => (index === 5 ? 0.09 : 0.03 + index / 10_000))),
  };
  const second: DecisionMember = {
    session: groupSession("14", 24),
    status: "trading",
    prices: prices(Array.from({ length: 24 }, (_, index) => (index === 20 ? 0.3 : 0.2 + index / 10_000))),
  };
  const block = (rows: ReturnType<typeof decisionRows>, sessionId: string) =>
    rows.filter((row) => row.sessionId === sessionId);

  it("ranks and leads each block by its own prices only", () => {
    const rows = decisionRows([first, second]);

    expect(rows.slice(0, 27).every((row) => row.sessionId === "13")).toBe(true);
    expect(block(rows, "13")[0]).toMatchObject({ outcomeIndex: 5, leading: true });
    expect(block(rows, "14")[0]).toMatchObject({ outcomeIndex: 20, leading: true });
    expect(rows.filter((row) => row.leading).map((row) => row.sessionId)).toEqual(["13", "14"]);
    for (const sessionId of ["13", "14"]) {
      const shown = block(rows, sessionId).map((row) => row.price);
      expect(shown).toEqual([...shown].sort((a, b) => b - a));
    }
  });

  it("gives each block the same rows whether or not the other is in the group", () => {
    const rows = decisionRows([first, second]);

    expect(decisionRows([first])).toEqual(block(rows, "13"));
    expect(decisionRows([second])).toEqual(block(rows, "14"));
  });

  it("keeps each price under its own outcome index where a pool is missing mid-list", () => {
    const member = { ...first, prices: prices([0.1, 0.5, 0.2, 0.4], [1]) };

    expect(decisionRows([member]).map((row) => [row.outcomeIndex, row.price, row.leading])).toEqual([
      [3, 0.4, true],
      [2, 0.2, false],
      [0, 0.1, false],
    ]);
  });
});

describe("decisionRows names a leader by the price as shown", () => {
  const member = (values: number[]): DecisionMember => ({
    session: groupSession("91", values.length),
    status: "trading",
    prices: prices(values),
  });

  it("names none where the top two differ only past the shown places", () => {
    const rows = decisionRows([member([0.04174, 0.04171, 0.01])]);

    expect(formatDecisionPrice(0.04171)).toBe(formatDecisionPrice(0.04174));
    expect(rows.some((row) => row.leading)).toBe(false);
    expect(rows.map((row) => row.outcomeIndex)).toEqual([0, 1, 2]);
  });

  it("names the top one where it shows higher by one place", () => {
    const step = 10 ** -DECISION_PRICE_DIGITS;
    const rows = decisionRows([member([0.0417, 0.0417 + step, 0.01])]);

    expect(rows[0]).toMatchObject({ outcomeIndex: 1, leading: true });
    expect(rows.filter((row) => row.leading)).toHaveLength(1);
  });

  it("does not flag an unknown or setting-up session as closed", () => {
    for (const status of ["unknown", "setting-up", "trading"] as const) {
      expect(decisionRows([{ ...member([0.5, 0.5]), status }]).every((row) => !row.closed)).toBe(true);
    }
    expect(decisionRows([{ ...member([0.5, 0.5]), status: "resolved" }]).every((row) => row.closed)).toBe(true);
  });

  it("flags only a pool with no liquidity at all as illiquid", () => {
    const pooled = (liquidity: bigint) => [
      { outcomeIndex: 0, price: 0.6, liquidity },
      { outcomeIndex: 1, price: 0.4, liquidity: 0n },
    ];
    const rows = (liquidity: bigint) => decisionRows([{ ...member([0.6, 0.4]), prices: pooled(liquidity) }]);

    for (const liquidity of [1n, 4n]) {
      expect(rows(liquidity).map((row) => [row.outcomeIndex, row.illiquid])).toEqual([
        [0, false],
        [1, true],
      ]);
    }
  });
});

// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { decisionRows, type DecisionMember, type DecisionPrice, type DecisionRow } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

/**
 * Acceptance A3 of issue 2026-11-26-foresight-session-groups-2-group-page: decision prices are shown as implied
 * probability with their session, not compared raw; rows with zero liquidity or a closed session are flagged.
 * Implied probability is price × the session's expected selected count (decision D30, section 11).
 */

/** Recorded from indexer f4792e4: every Devcon parent pool sits at 1/N with zero in-range liquidity. */
type ParentPriceRow = { i: number; price?: number; L?: string };
const parentPrices = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, "../../__fixtures__/devcon/parentPrices.json"), "utf8"),
) as Record<string, ParentPriceRow[]>;

/** The INVALID slot has no pool, so it carries no price. */
const recordedPrices = (sessionId: string): DecisionPrice[] =>
  parentPrices[sessionId]!.filter((row) => row.price !== undefined).map((row) => ({
    outcomeIndex: row.i,
    price: row.price!,
    liquidity: BigInt(row.L ?? "0"),
  }));

const devconMember = (sessionId: string, expectedRated: number): DecisionMember => {
  const prices = recordedPrices(sessionId);
  return { session: groupSession(sessionId, prices.length), status: "closed", expectedRated, prices };
};

/** A session's rows by outcome index. */
const rowsOf = (rows: DecisionRow[], sessionId: string) =>
  rows.filter((row) => row.sessionId === sessionId).sort((a, b) => a.outcomeIndex - b.outcomeIndex);

describe("decisionRows on a 27-event and a 24-event session at 1/N", () => {
  it("reads the recorded prices at 1/27 and 1/24", () => {
    expect(recordedPrices("13")).toHaveLength(27);
    expect(recordedPrices("14")).toHaveLength(24);
    for (const { price } of recordedPrices("13")) expect(price).toBeCloseTo(1 / 27, 5);
    for (const { price } of recordedPrices("14")) expect(price).toBeCloseTo(1 / 24, 5);
  });

  it("gives every outcome one row, carrying its session and its own index", () => {
    const rows = decisionRows([devconMember("13", 9), devconMember("14", 8)]);

    expect(rows).toHaveLength(27 + 24);
    expect(rowsOf(rows, "13").map((row) => row.outcomeIndex)).toEqual(Array.from({ length: 27 }, (_, index) => index));
    expect(rowsOf(rows, "14").map((row) => row.outcomeIndex)).toEqual(Array.from({ length: 24 }, (_, index) => index));
  });

  it("shows equal implied probability where each session selects the same share of its events", () => {
    const rows = decisionRows([devconMember("13", 9), devconMember("14", 8)]);

    for (const row of rows) expect(row.impliedProbability).toBeCloseTo(1 / 3, 4);
  });

  it("scales each session's price by its own expected selected count, not a shared one", () => {
    const rows = decisionRows([devconMember("13", 5), devconMember("14", 5)]);

    for (const row of rowsOf(rows, "13")) expect(row.impliedProbability).toBeCloseTo(5 / 27, 4);
    for (const row of rowsOf(rows, "14")) expect(row.impliedProbability).toBeCloseTo(5 / 24, 4);
  });

  it("flags every recorded row: zero liquidity, in a closed session", () => {
    const rows = decisionRows([devconMember("13", 9), devconMember("14", 8)]);

    for (const row of rows) expect({ illiquid: row.illiquid, closed: row.closed }).toEqual({ illiquid: true, closed: true });
  });
});

describe("decisionRows flags only the rows that are illiquid or closed", () => {
  const trading: DecisionMember = {
    session: groupSession("51", 3),
    status: "trading",
    expectedRated: 1,
    prices: [
      { outcomeIndex: 0, price: 0.5, liquidity: 10n ** 18n },
      { outcomeIndex: 1, price: 0.3, liquidity: 0n },
      { outcomeIndex: 2, price: 0.2, liquidity: 5n },
    ],
  };
  const closed: DecisionMember = {
    session: groupSession("52", 2),
    status: "closed",
    expectedRated: 1,
    prices: [
      { outcomeIndex: 0, price: 0.6, liquidity: 10n ** 18n },
      { outcomeIndex: 1, price: 0.4, liquidity: 10n ** 18n },
    ],
  };
  const rows = () => decisionRows([trading, closed]);
  const flags = (sessionId: string) =>
    Object.fromEntries(
      rowsOf(rows(), sessionId).map((row) => [row.outcomeIndex, { illiquid: row.illiquid, closed: row.closed }]),
    );

  it("flags the zero-liquidity row of a trading session, and no other row there", () => {
    expect(flags("51")).toEqual({
      0: { illiquid: false, closed: false },
      1: { illiquid: true, closed: false },
      2: { illiquid: false, closed: false },
    });
  });

  it("flags every row of a closed session as closed, though its pools hold liquidity", () => {
    expect(flags("52")).toEqual({ 0: { illiquid: false, closed: true }, 1: { illiquid: false, closed: true } });
  });

  it("keeps each row's implied probability within its own session", () => {
    expect(rowsOf(rows(), "51").map((row) => row.impliedProbability)).toEqual([0.5, 0.3, 0.2].map((p) => expect.closeTo(p, 9)));
    expect(rowsOf(rows(), "52").map((row) => row.impliedProbability)).toEqual([0.6, 0.4].map((p) => expect.closeTo(p, 9)));
  });
});

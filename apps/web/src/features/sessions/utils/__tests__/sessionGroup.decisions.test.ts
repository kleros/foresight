// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { decisionRows, type DecisionMember, type DecisionPrice, type DecisionRow } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

/**
 * Acceptance A3 of issue 2026-11-26-foresight-session-groups-2-group-page: decision prices are shown per session, each
 * session's events ranked within its own block with its own leader, never compared across sessions or shown as a
 * probability; rows with zero liquidity or a closed session are flagged.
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

const devconMember = (sessionId: string): DecisionMember => {
  const prices = recordedPrices(sessionId);
  return { session: groupSession(sessionId, prices.length), status: "closed", prices };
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
    const rows = decisionRows([devconMember("13"), devconMember("14")]);

    expect(rows).toHaveLength(27 + 24);
    expect(rowsOf(rows, "13").map((row) => row.outcomeIndex)).toEqual(Array.from({ length: 27 }, (_, index) => index));
    expect(rowsOf(rows, "14").map((row) => row.outcomeIndex)).toEqual(Array.from({ length: 24 }, (_, index) => index));
  });

  it("keeps each session's events in its own block, in outcome order and with no leader where they tie at 1/N", () => {
    const rows = decisionRows([devconMember("13"), devconMember("14")]);

    expect(rows.slice(0, 27).every((row) => row.sessionId === "13")).toBe(true);
    expect(rows.slice(27).every((row) => row.sessionId === "14")).toBe(true);
    expect(rows.slice(0, 27).map((row) => row.outcomeIndex)).toEqual(Array.from({ length: 27 }, (_, index) => index));
    expect(rows.slice(27).map((row) => row.outcomeIndex)).toEqual(Array.from({ length: 24 }, (_, index) => index));
    for (const row of rowsOf(rows, "13")) expect(row.price).toBe(0.037);
    for (const row of rowsOf(rows, "14")) expect(row.price).toBe(0.0417);
    expect(rows.some((row) => row.leading)).toBe(false);
  });

  it("ranks each block and picks its leader from its own prices, though every 24-event price is higher", () => {
    // distinct prices in a scrambled order; every one of session 14's sits above every one of session 13's
    const scrambled = (sessionId: string, count: number, step: number, base: number): DecisionMember => ({
      ...devconMember(sessionId),
      prices: Array.from({ length: count }, (_, index) => ({
        outcomeIndex: index,
        price: base + ((index * step) % count) * 0.0002,
        liquidity: 10n ** 18n,
      })),
    });
    const small = scrambled("13", 27, 7, 0.03);
    const large = scrambled("14", 24, 5, 0.04);
    const rows = decisionRows([small, large]);
    const byPrice = (member: DecisionMember) =>
      [...member.prices!].sort((a, b) => b.price - a.price).map((price) => price.outcomeIndex);

    expect(rows.slice(0, 27).map((row) => row.outcomeIndex)).toEqual(byPrice(small));
    expect(rows.slice(27).map((row) => row.outcomeIndex)).toEqual(byPrice(large));
    expect(rows.slice(0, 27)).toEqual(decisionRows([small]));
    expect(rows.filter((row) => row.leading).map((row) => [row.sessionId, row.outcomeIndex])).toEqual([
      ["13", 23],
      ["14", 19],
    ]);
  });

  it("flags every recorded row: zero liquidity, in a closed session", () => {
    const rows = decisionRows([devconMember("13"), devconMember("14")]);

    for (const row of rows) expect({ illiquid: row.illiquid, closed: row.closed }).toEqual({ illiquid: true, closed: true });
  });
});

describe("decisionRows flags only the rows that are illiquid or closed", () => {
  const trading: DecisionMember = {
    session: groupSession("51", 3),
    status: "trading",
    prices: [
      { outcomeIndex: 0, price: 0.5, liquidity: 10n ** 18n },
      { outcomeIndex: 1, price: 0.3, liquidity: 0n },
      { outcomeIndex: 2, price: 0.2, liquidity: 5n },
    ],
  };
  const closed: DecisionMember = {
    session: groupSession("52", 2),
    status: "closed",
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

  it("ranks each session's rows by its own prices and leads each with its own highest", () => {
    const ranked = (sessionId: string) =>
      rows()
        .filter((row) => row.sessionId === sessionId)
        .map((row) => ({ outcomeIndex: row.outcomeIndex, price: row.price, leading: row.leading }));

    expect(ranked("51")).toEqual([
      { outcomeIndex: 0, price: 0.5, leading: true },
      { outcomeIndex: 1, price: 0.3, leading: false },
      { outcomeIndex: 2, price: 0.2, leading: false },
    ]);
    expect(ranked("52")).toEqual([
      { outcomeIndex: 0, price: 0.6, leading: true },
      { outcomeIndex: 1, price: 0.4, leading: false },
    ]);
  });
});

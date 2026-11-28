// @vitest-environment node
import { describe, expect, it } from "vitest";

import { buildChartSeries } from "../chartSeries";
import {
  decisionRows,
  groupAmounts,
  groupChart,
  groupRows,
  type DecisionMember,
  type DecisionPrice,
  type MemberAmounts,
} from "../sessionGroup";
import { groupOption, groupSession } from "./groupFixtures";

/**
 * Issue 2026-11-26-foresight-session-groups-2-group-page, beside the frozen acceptance tests: A3 as Harman amended it
 * (each session its own block, ranked and led by its own prices, never a probability), and the edges of A1, A2 and A4.
 */

const WAD = 10n ** 18n;

/** Distinct prices in a scrambled order, from `base` up in steps of 0.0002. */
const scrambled = (count: number, step: number, base: number): DecisionPrice[] =>
  Array.from({ length: count }, (_, index) => ({
    outcomeIndex: index,
    price: base + ((index * step) % count) * 0.0002,
    liquidity: WAD,
  }));

const member = (id: string, prices: DecisionPrice[], status: DecisionMember["status"] = "trading"): DecisionMember => ({
  session: groupSession(id, prices.length),
  status,
  prices,
});

const byPrice = (prices: readonly DecisionPrice[]) =>
  [...prices].sort((a, b) => b.price - a.price).map((each) => each.outcomeIndex);

describe("decisionRows on a 27-event and a 24-event session whose 24-event prices are all higher", () => {
  const small = member("13", scrambled(27, 7, 0.03));
  const large = member("14", scrambled(24, 5, 0.04));
  const rows = () => decisionRows([small, large]);

  it("keeps each session's rows in one block, in member order", () => {
    expect(
      rows()
        .slice(0, 27)
        .every((row) => row.sessionId === "13"),
    ).toBe(true);
    expect(
      rows()
        .slice(27)
        .every((row) => row.sessionId === "14"),
    ).toBe(true);
  });

  it("ranks each block by its own prices", () => {
    expect(
      rows()
        .slice(0, 27)
        .map((row) => row.outcomeIndex),
    ).toEqual(byPrice(small.prices!));
    expect(
      rows()
        .slice(27)
        .map((row) => row.outcomeIndex),
    ).toEqual(byPrice(large.prices!));
  });

  it("leads each block with its own highest price", () => {
    expect(
      rows()
        .filter((row) => row.leading)
        .map((row) => [row.sessionId, row.outcomeIndex]),
    ).toEqual([
      ["13", byPrice(small.prices!)[0]],
      ["14", byPrice(large.prices!)[0]],
    ]);
  });

  it("gives a block the same rows whether or not the other session is in the group", () => {
    expect(rows().slice(0, 27)).toEqual(decisionRows([small]));
    expect(rows().slice(27)).toEqual(decisionRows([large]));
  });

  it("shows the raw price, with no probability field", () => {
    for (const row of rows()) expect(row).not.toHaveProperty("impliedProbability");
    expect(rows()[0]!.price).toBe(Math.max(...small.prices!.map((each) => each.price)));
  });
});

describe("decisionRows ties and gaps", () => {
  it("names no leader where the top prices tie at the shown precision, and keeps outcome order", () => {
    const prices = [0.037036999999999994, 0.037037, 0.037036999999999994].map((price, outcomeIndex) => ({
      outcomeIndex,
      price,
      liquidity: 0n,
    }));
    const rows = decisionRows([member("21", prices)]);

    expect(rows.map((row) => row.outcomeIndex)).toEqual([0, 1, 2]);
    expect(rows.some((row) => row.leading)).toBe(false);
  });

  it("puts an unpriced outcome last and flags it as illiquid", () => {
    const rows = decisionRows([
      {
        ...member("22", []),
        session: groupSession("22", 3),
        prices: [{ outcomeIndex: 2, price: 0.4, liquidity: WAD }],
      },
    ]);

    expect(rows.map((row) => [row.outcomeIndex, row.price, row.illiquid, row.leading])).toEqual([
      [2, 0.4, false, true],
      [0, null, true, false],
      [1, null, true, false],
    ]);
  });

  it("flags nothing as illiquid while the prices are unread", () => {
    const rows = decisionRows([{ session: groupSession("23", 2), status: "trading", prices: undefined }]);

    expect(rows.map((row) => [row.price, row.illiquid, row.leading])).toEqual([
      [null, false, false],
      [null, false, false],
    ]);
  });

  it("flags every row of a member that is not trading, whichever status it has", () => {
    for (const status of ["closed", "resolved", "setting-up"] as const) {
      const rows = decisionRows([member("24", scrambled(2, 1, 0.5), status)]);
      expect(
        rows.every((row) => row.closed),
        status,
      ).toBe(true);
    }
    expect(decisionRows([member("24", scrambled(2, 1, 0.5))]).some((row) => row.closed)).toBe(false);
  });

  it("does not flag a member whose status is unknown as not trading", () => {
    expect(decisionRows([member("25", scrambled(2, 1, 0.5), "unknown")]).some((row) => row.closed)).toBe(false);
  });
});

describe("groupRows reads each option's own outcome index", () => {
  it("keys a row by its option's outcome index, not its place in the list", () => {
    const options = [2, 0, 1].map((outcomeIndex) => groupOption("31", outcomeIndex));
    const rows = groupRows([{ session: groupSession("31", 3, { options }) }]);

    expect(rows.map((row) => [row.outcomeIndex, row.option.name])).toEqual([
      [2, "Event 31.2"],
      [0, "Event 31.0"],
      [1, "Event 31.1"],
    ]);
  });
});

describe("groupAmounts keeps each member's precision until the sum", () => {
  const amounts = (outcomeCount: number, volume: bigint): MemberAmounts => ({
    session: groupSession("41", outcomeCount),
    cost: 0n,
    pnl: 0n,
    volume,
    notional: 0n,
    positions: 0n,
  });

  it("does not cut a sub-cent amount before dividing it by the outcome count", () => {
    expect(groupAmounts([amounts(1, (199n * WAD) / 10_000n)]).volume).toBeCloseTo(0.0199, 9);
    expect(groupAmounts([amounts(4, (199n * WAD) / 10_000n)]).volume).toBeCloseTo(0.0199 / 4, 9);
  });
});

describe("groupChart for a member trading past its resolution date", () => {
  const H = 3600;
  const T0 = 1_793_000_400 - (1_793_000_400 % H);
  const NOW = T0 + 10 * H;
  const session = groupSession("51", 1, { openedAt: new Date(T0 * 1000), closesAt: new Date((T0 + 3 * H) * 1000) });
  const option = session.options[0]!;
  const data = [
    {
      option: { ...option, lowerBound: 0, upperBound: 100 },
      points: [
        { timestamp: T0, value: 50 },
        { timestamp: T0 + H, value: 55 },
      ],
    },
  ];

  it("ends it now while it trades, though its resolution date has passed", () => {
    const [chart] = groupChart([{ session, status: "trading", data }], NOW);

    expect(chart!.endTime).toBe(NOW);
    expect(chart!.series).toEqual(buildChartSeries(data, T0, NOW));
  });

  it("starts it at the member's opening, though its first price point comes later", () => {
    const late = [
      { ...data[0]!, points: data[0]!.points.map((point) => ({ ...point, timestamp: point.timestamp + 2 * H })) },
    ];
    const [chart] = groupChart([{ session, status: "trading", data: late }], NOW);

    expect(chart!.startTime).toBe(T0);
    expect(chart!.series).toEqual(buildChartSeries(late, T0, NOW));
  });

  it("ends it at its resolution date once it stops trading", () => {
    for (const status of ["closed", "resolved", "unknown"] as const) {
      expect(groupChart([{ session, status, data }], NOW)[0]!.endTime, status).toBe(T0 + 3 * H);
    }
  });
});

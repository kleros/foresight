// @vitest-environment node
import { getAddress } from "viem";
import { describe, expect, it } from "vitest";

import { sessionResults } from "@/utils/sessionResults";

import type { ParentResolution } from "@/types/sessionResolution";

import type { SessionChartData } from "../../types";
import { GRID_STEP_SECONDS } from "../chartSeries";
import {
  DECISION_PRICE_DIGITS,
  decisionRows,
  formatDecisionPrice,
  groupChart,
  groupRows,
  type DecisionMember,
} from "../sessionGroup";
import { groupOption, groupSession } from "./groupFixtures";

/** Devcon session 13's parent market, as a chain read hands it back: checksummed. */
const DEVCON_PARENT = "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c";

describe("groupRows reads a member's results by its checksummed markets", () => {
  const options = [0, 1, 2].map((index) => ({
    ...groupOption("81", index),
    market: getAddress(`${DEVCON_PARENT.slice(0, 41)}${index}`),
  }));
  const session = groupSession("81", 3, { options });
  const parent: ParentResolution = {
    resolved: true,
    invalid: false,
    winningOutcomes: [1],
    payoutNumerators: [0n, 1n, 0n, 0n],
    payoutDenominator: 1n,
  };

  it("gives every row the result its own session page reads", () => {
    expect(options.some((option) => option.market !== option.market.toLowerCase())).toBe(true);
    const alone = sessionResults(parent, {}, options)!;
    const rows = groupRows([{ session, resolution: { parent, children: {} } }]);

    expect(rows.map((row) => row.result)).toEqual(options.map((option) => alone.options[option.market.toLowerCase()]));
    expect(rows.map((row) => row.result?.kind)).toEqual(["not-selected", "unread", "not-selected"]);
  });
});

describe("groupRows keys each row by its option's own outcome index", () => {
  it("keeps the index where options are shuffled and not dense", () => {
    const options = [3, 0, 2].map((index) => groupOption("82", index));
    const rows = groupRows([{ session: groupSession("82", 4, { options }) }]);

    expect(rows.map((row) => [row.option.name, row.outcomeIndex])).toEqual([
      ["Event 82.3", 3],
      ["Event 82.0", 0],
      ["Event 82.2", 2],
    ]);
  });
});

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

describe("groupChart starts a member at its opening, though its first price comes later", () => {
  const H = GRID_STEP_SECONDS;
  const T0 = 1_793_000_000 - (1_793_000_000 % H);
  const option = groupSession("95", 1).options[0]!;
  const data: SessionChartData = [
    { option: { ...option, lowerBound: 0, upperBound: 100 }, points: [{ timestamp: T0 + 3 * H, value: 40 }] },
  ];

  it("keeps the opening as the start", () => {
    const session = groupSession("95", 1, { openedAt: new Date(T0 * 1000), closesAt: new Date((T0 + 9 * H) * 1000) });
    const [chart] = groupChart([{ session, status: "trading", data }], T0 + 6 * H);

    expect(chart!.startTime).toBe(T0);
    expect(chart!.series[0]!.points[0]!.timestamp).toBe(T0);
  });
});

describe("groupChart ends each member by its own status and close", () => {
  const H = GRID_STEP_SECONDS;
  const T0 = 1_793_000_000 - (1_793_000_000 % H);
  const chartOf = (id: string): SessionChartData => [
    {
      option: { ...groupSession(id, 1).options[0]!, lowerBound: 0, upperBound: 100 },
      points: [{ timestamp: T0 + H, value: 40 }],
    },
  ];
  const at = (id: string, closesAfter: number) =>
    groupSession(id, 1, { openedAt: new Date(T0 * 1000), closesAt: new Date((T0 + closesAfter * H) * 1000) });
  const now = T0 + 20 * H;

  it("ends a trading member past its close at now", () => {
    const [chart] = groupChart([{ session: at("96", 5), status: "trading", data: chartOf("96") }], now);

    expect(chart!.endTime).toBe(now);
  });

  it("ends each non-trading member at its own close, in either group order", () => {
    const closed = { session: at("97", 5), status: "closed" as const, data: chartOf("97") };
    const resolved = { session: at("98", 9), status: "resolved" as const, data: chartOf("98") };
    const ends = (members: (typeof closed | typeof resolved)[]) =>
      Object.fromEntries(groupChart(members, now).map((chart) => [chart.sessionId, chart.endTime]));

    for (const members of [
      [closed, resolved],
      [resolved, closed],
    ]) {
      expect(ends(members)).toEqual({ "97": T0 + 5 * H, "98": T0 + 9 * H });
    }
  });
});

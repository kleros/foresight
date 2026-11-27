import { describe, expect, it } from "vitest";

import type { SessionChartData } from "../../types";
import { buildChartSeries, chartEndTime, GRID_STEP_SECONDS } from "../chartSeries";
import { groupChart, type ChartMember } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

/**
 * Acceptance A4 of issue 2026-11-26-foresight-session-groups-2-group-page: the chart keeps each member's own
 * start and close.
 */

const H = GRID_STEP_SECONDS;
const T0 = 1_793_000_000 - (1_793_000_000 % H);
const NOW = T0 + 10 * H;

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const at = (unix: number) => new Date(unix * 1000);

function chartData(sessionId: string, points: [number, number][]): SessionChartData {
  const option = groupSession(sessionId, 1).options[0]!;
  return [
    {
      option: {
        market: option.market,
        name: option.name,
        color: option.color,
        unit: option.unit,
        lowerBound: 0,
        upperBound: 100,
      },
      points: points.map(([timestamp, value]) => ({ timestamp, value })),
    },
  ];
}

/** Opens first, closed after three hours. */
const early: ChartMember = {
  session: groupSession("61", 1, { openedAt: at(T0), closesAt: at(T0 + 3 * H) }),
  status: "closed",
  data: chartData("61", [
    [T0, 50],
    [T0 + H + 600, 40],
    [T0 + 2 * H + 900, 45],
  ]),
};

/** Opens four hours later and still trades. */
const late: ChartMember = {
  session: groupSession("62", 1, { openedAt: at(T0 + 4 * H), closesAt: at(T0 + 20 * H) }),
  status: "trading",
  data: chartData("62", [
    [T0 + 4 * H, 50],
    [T0 + 5 * H + 300, 70],
    [T0 + 7 * H + 120, 65],
  ]),
};

const memberOf = (charts: ReturnType<typeof groupChart>, sessionId: string) => {
  const chart = charts.find((each) => each.sessionId === sessionId);
  expect(chart, `a chart for session ${sessionId}`).toBeDefined();
  return chart!;
};

describe("groupChart with two members opening at different times", () => {
  const charts = () => groupChart([early, late], NOW);

  it("gives each member a chart of its own", () => {
    expect(charts().map((chart) => chart.sessionId).sort()).toEqual(["61", "62"]);
  });

  it("starts each member at its own opening", () => {
    expect(memberOf(charts(), "61").startTime).toBe(seconds(early.session.openedAt));
    expect(memberOf(charts(), "62").startTime).toBe(seconds(late.session.openedAt));
  });

  it("ends the closed member at its own close and the trading one at now", () => {
    expect(memberOf(charts(), "61").endTime).toBe(chartEndTime(early.data, seconds(early.session.closesAt!), NOW));
    expect(memberOf(charts(), "61").endTime).toBe(T0 + 3 * H);
    expect(memberOf(charts(), "62").endTime).toBe(chartEndTime(late.data, null, NOW));
    expect(memberOf(charts(), "62").endTime).toBe(NOW);
  });

  it("builds each member's series over its own window, as its session page does", () => {
    for (const [member, start, end] of [
      [early, T0, T0 + 3 * H],
      [late, T0 + 4 * H, NOW],
    ] as const) {
      const chart = memberOf(charts(), member.session.id);
      expect(chart.series).toEqual(buildChartSeries(member.data, start, end));
      const times = chart.series[0]!.points.map((point) => point.timestamp);
      expect(Math.min(...times)).toBe(start);
      expect(Math.max(...times)).toBe(end);
    }
  });

  it("gives a member the same chart whether or not the other is in the group", () => {
    expect(memberOf(groupChart([early], NOW), "61")).toEqual(memberOf(charts(), "61"));
    expect(memberOf(groupChart([late], NOW), "62")).toEqual(memberOf(charts(), "62"));
  });
});

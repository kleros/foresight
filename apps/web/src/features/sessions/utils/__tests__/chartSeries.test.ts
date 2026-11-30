import { describe, expect, it } from "vitest";

import { addresses, dune } from "@/testing/fixtures";

import type { SessionChartSeries } from "../../types";
import { buildChartSeries, chartEndTime, chartTimestamps, GRID_STEP_SECONDS, gridStep } from "../chartSeries";

const S = GRID_STEP_SECONDS;

function series(
  points: SessionChartSeries["points"],
  bounds: { lowerBound: number; upperBound: number } = { lowerBound: 0, upperBound: 500 },
): SessionChartSeries {
  return {
    option: {
      market: addresses.childMarkets[0],
      name: dune.director.displayName,
      color: dune.director.color,
      unit: dune.unit,
      ...bounds,
    },
    points,
  };
}

const values = (built: ReturnType<typeof buildChartSeries>) => built[0]?.points.map(({ value }) => value);

/** The first series' value at each of `times`, which must be bars of it. */
const valuesAt = (built: ReturnType<typeof buildChartSeries>, times: number[]) =>
  times.map((time) => built[0]?.points.find((point) => point.timestamp === time)?.value);

const gaps = (times: number[]) => times.slice(1).map((time, index) => time - times[index]!);

describe("chartTimestamps", () => {
  it("steps evenly from first to last", () => {
    const times = chartTimestamps(0, 2 * S);

    expect(times[0]).toBe(0);
    expect(times.at(-1)).toBe(2 * S);
    expect(new Set(gaps(times))).toEqual(new Set([gridStep(2 * S)]));
  });

  it("starts on the whole step at or before the first timestamp, and ends on the exact last timestamp", () => {
    const first = 16 * S + 29 * 60;
    const last = 19 * S + 39 * 60 + 7;
    const step = gridStep(last - first);
    const times = chartTimestamps(first, last);

    expect(times.slice(0, -1).every((time) => time % step === 0)).toBe(true);
    expect(times[0]).toBeLessThanOrEqual(first);
    expect(first - times[0]!).toBeLessThan(step);
    expect(times.at(-1)).toBe(last);
    expect(Math.max(...gaps(times))).toBe(step);
  });

  it("is empty when the range is inverted", () => {
    expect(chartTimestamps(S, 0)).toEqual([]);
  });

  it("is the one timestamp for an empty range", () => {
    expect(chartTimestamps(S, S)).toEqual([S]);
  });
});

describe("gridStep", () => {
  it("draws a few hours by the minute", () => {
    expect(gridStep(3 * S)).toBe(60);
  });

  it("draws at most 300 bars, at the smallest step that fits", () => {
    for (const span of [S, 5 * S, 24 * S, 7 * 24 * S, 60 * 24 * S, 900 * 24 * S]) {
      expect(span / gridStep(span), `span ${span}`).toBeLessThanOrEqual(300);
    }
    expect(gridStep(30 * 24 * S)).toBe(6 * S);
  });
});

describe("chartEndTime", () => {
  const traded = (...timestamps: number[]) => [series(timestamps.map((timestamp) => ({ timestamp, value: 100 })))];

  it("runs past the close to the last trade once both are over", () => {
    expect(chartEndTime(traded(10, 30 * S), 20 * S, 40 * S)).toBe(30 * S);
  });

  it("stops at the close when nothing traded after it", () => {
    expect(chartEndTime(traded(10, 5 * S), 20 * S, 40 * S)).toBe(20 * S);
  });

  it("runs to now while the session is still open", () => {
    expect(chartEndTime(traded(10, 5 * S), 60 * S, 40 * S)).toBe(40 * S);
  });

  it("runs to now when the session has no close", () => {
    expect(chartEndTime(traded(10, 5 * S), null, 40 * S)).toBe(40 * S);
  });

  it("takes the latest last point across the options", () => {
    const data = [...traded(10, 25 * S), ...traded(10, 30 * S), series([])];

    expect(chartEndTime(data, 20 * S, 40 * S)).toBe(30 * S);
  });
});

describe("buildChartSeries", () => {
  it("carries the last value forward until the next trade", () => {
    // the 125 seed is dropped; the grid reads the surviving trades
    const points = [
      { timestamp: 0, value: 125 },
      { timestamp: 0, value: 100 },
      { timestamp: 2 * S, value: 300 },
    ];

    expect(valuesAt(buildChartSeries([series(points)], 0, 3 * S), [0, S, 2 * S, 3 * S])).toEqual([100, 100, 300, 300]);
  });

  it("carries the earliest value back to grid times before it", () => {
    const points = [
      { timestamp: 0, value: 125 },
      { timestamp: 2 * S, value: 300 },
    ];

    expect(valuesAt(buildChartSeries([series(points)], 0, 2 * S), [0, S, 2 * S])).toEqual([300, 300, 300]);
  });

  it("drops the seeded first price once a trade follows", () => {
    const points = [
      { timestamp: 0, value: 125 },
      { timestamp: S, value: 200 },
    ];

    expect(valuesAt(buildChartSeries([series(points)], 0, S), [0, S])).toEqual([200, 200]);
  });

  it("keeps a lone seeded price", () => {
    expect(new Set(values(buildChartSeries([series([{ timestamp: 0, value: 125 }])], 0, S)))).toEqual(new Set([125]));
  });

  it("skips leading values pinned to a bound", () => {
    const points = [
      { timestamp: 0, value: 500 },
      { timestamp: S, value: 0.2 },
      { timestamp: 2 * S, value: 125 },
    ];

    expect(new Set(values(buildChartSeries([series(points)], 0, 2 * S)))).toEqual(new Set([125]));
  });

  it("skips values still pinned to the top of the scale", () => {
    const points = [
      { timestamp: 0, value: 125 },
      { timestamp: S, value: 500 },
      { timestamp: 2 * S, value: 300 },
    ];

    expect(new Set(values(buildChartSeries([series(points)], 0, 2 * S)))).toEqual(new Set([300]));
  });

  it("shows a trade between grid times from the next grid time on, with no bar of its own", () => {
    const points = [
      { timestamp: 0, value: 125 },
      { timestamp: 30, value: 100 },
      { timestamp: 90, value: 150 },
      { timestamp: 90, value: 175 },
      { timestamp: S + 30, value: 200 },
    ];

    const built = buildChartSeries([series(points)], 0, 2 * S);
    const times = built[0]!.points.map(({ timestamp }) => timestamp);

    expect(times).toEqual(chartTimestamps(0, 2 * S));
    expect(valuesAt(built, [0, 60, 120, S, S + 60, 2 * S])).toEqual([100, 100, 175, 175, 200, 200]);
  });

  it("gives every series of a chart the same bars, whenever each one traded", () => {
    const built = buildChartSeries(
      [
        series([
          { timestamp: 0, value: 10 },
          { timestamp: 61, value: 20 },
        ]),
        series([
          { timestamp: 0, value: 10 },
          { timestamp: 3001, value: 30 },
        ]),
      ],
      0,
      S,
    );

    expect(built[1]!.points.map(({ timestamp }) => timestamp)).toEqual(
      built[0]!.points.map(({ timestamp }) => timestamp),
    );
  });

  it("leaves out trades outside the drawn range", () => {
    const points = [
      { timestamp: 0, value: 125 },
      { timestamp: 60, value: 100 },
      { timestamp: 2 * S, value: 300 },
    ];

    const built = buildChartSeries([series(points)], 0, S);

    expect(built[0]?.points.at(-1)).toEqual({ timestamp: S, value: 100 });
  });

  it("draws a trade after the close up to the bound chartEndTime gives", () => {
    // DevCon Arcade UP pool on 0 to 150: closes 13 Sep 12:00, last swap 30 Sep 23:57:40 at price 0.56126
    const closesAt = 1789300800;
    const lastSwap = 1790812660;
    const points = [
      { timestamp: 1788662160, value: 0.5 * 150 },
      { timestamp: 1789300000, value: 86.0 },
      { timestamp: lastSwap, value: 0.56126 * 150 },
    ];
    const data = [series(points, { lowerBound: 0, upperBound: 150 })];

    const built = buildChartSeries(data, 1787926020, chartEndTime(data, closesAt, 1793318400))[0]?.points;

    expect(built?.at(-1)).toEqual({ timestamp: lastSwap, value: 0.56126 * 150 });
  });

  it("draws a series with no points flat at the lower bound", () => {
    const empty = series([], { lowerBound: 100, upperBound: 500 });

    expect(new Set(values(buildChartSeries([empty], 0, S)))).toEqual(new Set([100]));
  });
});

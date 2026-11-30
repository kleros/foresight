import type { SessionChartData, SessionChartOption, SessionChartPoint } from "../types";

export const GRID_STEP_SECONDS = 60 * 60;

/** Bar widths in seconds. lightweight-charts gives every timestamp one equal-width bar, whatever the gap to the next. */
const GRID_STEPS = [
  60,
  5 * 60,
  15 * 60,
  30 * 60,
  GRID_STEP_SECONDS,
  2 * GRID_STEP_SECONDS,
  6 * GRID_STEP_SECONDS,
  24 * GRID_STEP_SECONDS,
];
const MAX_BARS = 300;

/** The smallest step that draws `span` seconds in at most MAX_BARS bars. */
export const gridStep = (span: number): number => {
  const day = GRID_STEPS.at(-1)!;
  return GRID_STEPS.find((step) => span / step <= MAX_BARS) ?? day * Math.ceil(span / day / MAX_BARS);
};

/**
 * Every multiple of the step from the one at or before `first`, then `last`: one bar per step, so the axis reads in
 * even time, and the first bar sits on a whole step, where lightweight-charts can label it inside the chart.
 */
export const chartTimestamps = (firstTimestamp: number, lastTimestamp: number): number[] => {
  if (firstTimestamp > lastTimestamp) return [];
  const step = gridStep(lastTimestamp - firstTimestamp);

  const timestamps: number[] = [];
  for (let time = Math.floor(firstTimestamp / step) * step; time < lastTimestamp; time += step) timestamps.push(time);
  timestamps.push(lastTimestamp);

  return timestamps;
};

// A session's last trade can come after its resolution date, so the line runs to the later of the two;
// with no `closesAt`, as for a session still trading, it runs to now.
export function chartEndTime(data: SessionChartData, closesAt: number | null, now: number): number {
  const lastPoint = Math.max(0, ...data.map(({ points }) => points.at(-1)?.timestamp ?? 0));
  return Math.min(now, Math.max(closesAt ?? Number.POSITIVE_INFINITY, lastPoint));
}

// The first point is the pool's seeded price, not a trade; bound-pinned values are pre-liquidity noise.
const firstTradedIndex = (points: SessionChartPoint[], option: SessionChartOption): number => {
  const floor = option.lowerBound + 0.001 * (option.upperBound - option.lowerBound);

  for (const [i, point] of points.entries()) {
    const isExtreme = point.value >= option.upperBound || point.value < floor;
    if (!isExtreme && i > 0) return i;
  }

  return 0;
};

export function buildChartSeries(data: SessionChartData, startTime: number, endTime: number): SessionChartData {
  const timestamps = chartTimestamps(startTime, endTime);

  return data.map(({ option, points }) => {
    const normalized = points.slice(firstTradedIndex(points, option));
    const first = normalized[0];

    // a trade between grid times shows from the next grid time on
    const gridPoints = timestamps.map((timestamp) => {
      if (first === undefined) return { timestamp, value: option.lowerBound };

      let closest = first;
      for (const point of normalized) {
        if (point.timestamp <= timestamp) closest = point;
        else break;
      }

      return { timestamp, value: closest.value };
    });

    return { option, points: gridPoints };
  });
}

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { addresses } from "@/testing/fixtures";

import type { SessionChartData } from "../../types";
import { SessionChart } from "../SessionChart";

/** Series added by each chart build, in build order. */
const builds = vi.hoisted(() => [] as number[]);

vi.mock("lightweight-charts", () => {
  const series = { setData: () => {}, setSeriesOrder: () => {}, applyOptions: () => {} };
  return {
    LineSeries: "Line",
    LineStyle: { Dashed: 2, SparseDotted: 4 },
    createChart: () => {
      builds.push(0);
      return {
        addSeries: () => {
          builds[builds.length - 1]! += 1;
          return series;
        },
        applyOptions: () => {},
        timeScale: () => ({ fitContent: () => {} }),
        remove: () => {},
      };
    },
  };
});

const CINEMA = "0xdddddddddddddddddddddddddddddddddddddddd";

const optionOf = (index: number, name: string) => ({
  market: addresses.childMarkets[index] ?? CINEMA,
  name,
  color: index === 0 ? "#ff0000" : "#0000ff",
  unit: null,
  lowerBound: 0,
  upperBound: 100,
});

const chartData = (): SessionChartData => [
  { option: optionOf(0, "Arcade"), points: [{ timestamp: 1_788_000_000, value: 40 }] },
  { option: optionOf(1, "Bowling"), points: [{ timestamp: 1_788_000_000, value: 60 }] },
];

describe("SessionChart's hidden series", () => {
  beforeEach(() => {
    builds.length = 0;
  });

  it("stay hidden when the same markets arrive in a new data array", () => {
    const { rerender } = render(
      <SessionChart data={chartData()} startTime={1_787_000_000} endTime={null} noun="events" />,
    );
    fireEvent.click(screen.getByTitle(/^Arcade /));
    expect(builds.at(-1)).toBe(1);

    rerender(<SessionChart data={chartData()} startTime={1_787_000_000} endTime={null} noun="events" />);

    expect(builds.at(-1)).toBe(1);
    expect(screen.getByTitle(/^Arcade /)).toHaveClass("opacity-40");
  });

  it("show every series again once the markets change", () => {
    const { rerender } = render(
      <SessionChart data={chartData()} startTime={1_787_000_000} endTime={null} noun="events" />,
    );
    fireEvent.click(screen.getByTitle(/^Arcade /));

    const [, bowling] = chartData();
    rerender(
      <SessionChart
        data={[bowling!, { option: optionOf(2, "Cinema"), points: [{ timestamp: 1_788_000_000, value: 20 }] }]}
        startTime={1_787_000_000}
        endTime={null}
        noun="events"
      />,
    );

    expect(builds.at(-1)).toBe(2);
  });
});

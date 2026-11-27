import { describe, expect, it } from "vitest";

import type { SessionChartData } from "../../types";
import { GRID_STEP_SECONDS } from "../chartSeries";
import { decisionRows, groupAmounts, groupChart, groupRows } from "../sessionGroup";
import { groupOption, groupSession } from "./groupFixtures";

const WAD = 10n ** 18n;

describe("groupAmounts below a cent", () => {
  it("converts each member's full underlying, not a rounded one", () => {
    // 0.004 underlying over 5 events and 0.009 over 3
    const totals = groupAmounts([
      { session: groupSession("71", 5), cost: 0n, pnl: 0n, volume: (4n * WAD) / 1000n, notional: 0n, positions: 0n },
      { session: groupSession("72", 3), cost: 0n, pnl: 0n, volume: (9n * WAD) / 1000n, notional: 0n, positions: 0n },
    ]);

    expect(totals.volume).toBeCloseTo(0.0008 + 0.003, 9);
  });
});

describe("groupRows where options are not listed in outcome order", () => {
  it("keys each row by the option's own outcome index", () => {
    const session = groupSession("73", 3, {
      options: [groupOption("73", 2), groupOption("73", 0), groupOption("73", 1)],
    });

    const rows = groupRows([{ session }]);

    expect(rows.map((row) => [row.option.outcomeIndex, row.outcomeIndex])).toEqual([
      [2, 2],
      [0, 0],
      [1, 1],
    ]);
  });
});

describe("decisionRows of a resolved member", () => {
  it("flags every row as closed", () => {
    const rows = decisionRows([
      {
        session: groupSession("74", 2),
        status: "resolved",
        expectedRated: 1,
        prices: [
          { outcomeIndex: 0, price: 0.5, liquidity: WAD },
          { outcomeIndex: 1, price: 0.5, liquidity: WAD },
        ],
      },
    ]);

    expect(rows.map((row) => row.closed)).toEqual([true, true]);
  });
});

describe("groupChart of a member trading past its resolution date", () => {
  const H = GRID_STEP_SECONDS;
  const T0 = 1_793_000_000 - (1_793_000_000 % H);
  const NOW = T0 + 10 * H;
  const at = (unix: number) => new Date(unix * 1000);
  const session = groupSession("75", 1, { openedAt: at(T0), closesAt: at(T0 + 3 * H) });
  const data: SessionChartData = [
    {
      option: { ...session.options[0]!, lowerBound: 0, upperBound: 100 },
      points: [
        { timestamp: T0, value: 50 },
        { timestamp: T0 + 5 * H, value: 60 },
      ],
    },
  ];

  it("runs its line to now while it still trades", () => {
    expect(groupChart([{ session, status: "trading", data }], NOW)[0]!.endTime).toBe(NOW);
  });

  it("ends its line at its last trade once it no longer trades", () => {
    expect(groupChart([{ session, status: "closed", data }], NOW)[0]!.endTime).toBe(T0 + 5 * H);
  });
});

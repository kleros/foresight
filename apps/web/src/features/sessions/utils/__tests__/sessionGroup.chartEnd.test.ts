import { describe, expect, it } from "vitest";

import type { SessionChartData } from "../../types";
import { GRID_STEP_SECONDS } from "../chartSeries";
import { groupChart } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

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

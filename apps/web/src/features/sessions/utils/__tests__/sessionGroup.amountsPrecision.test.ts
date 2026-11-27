import { describe, expect, it } from "vitest";

import { groupAmounts } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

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

import { describe, expect, it } from "vitest";

import { decisionRows } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

const WAD = 10n ** 18n;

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

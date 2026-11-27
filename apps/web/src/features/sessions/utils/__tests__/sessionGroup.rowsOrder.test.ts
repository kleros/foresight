import { describe, expect, it } from "vitest";

import { groupRows } from "../sessionGroup";
import { groupOption, groupSession } from "./groupFixtures";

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

import { afterEach, describe, expect, it } from "vitest";

import { disposePlayed, NAMES, play } from "./support/groupMatrix";

afterEach(disposePlayed);

describe("createGroupPredictRun's money rules over every pair of faults (A4, A5, T1-T3)", () => {
  const cases = NAMES.flatMap((first) => NAMES.map((second) => [first, second] as const));

  it.each(cases)("rejecting session-1 batch 2, then %s, then %s", async (first, second) => {
    expect(await play("cash", "session-1 batch 2", [first, second])).toEqual([]);
  });
});

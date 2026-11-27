import { afterEach, describe, expect, it } from "vitest";

import { disposePlayed, FUNDINGS, NAMES, play, REJECTIONS } from "./support/groupMatrix";

afterEach(disposePlayed);

describe("createGroupPredictRun's money rules over every single fault and rejection (A4, A5, T1-T3)", () => {
  const cases = Object.keys(FUNDINGS).flatMap((funding) =>
    Object.keys(REJECTIONS).flatMap((rejection) => NAMES.map((action) => [funding, rejection, action] as const)),
  );

  it.each(cases)("%s, rejecting %s, then %s", async (funding, rejection, action) => {
    expect(await play(funding, rejection, [action])).toEqual([]);
  });
});

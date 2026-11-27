import { afterEach, describe, expect, it } from "vitest";

import { disposePlayed, play } from "./support/groupMatrix";

afterEach(disposePlayed);

describe("createGroupPredictRun's money rules over chosen triples (A4, A5, T1-T3)", () => {
  const triples: [string, string, string, string][] = [
    ["session-1 batch 1", "reopen", "+80h", "start"],
    ["session-1 batch 2", "+71h", "reopen", "+80h"],
    ["session-1 batch 2", "members permuted", "reopen", "go"],
    ["session-1 batch 2", "second tab", "reopen", "go"],
    ["session-1 batch 2", "write refused", "go", "reopen"],
    ["session-1 batch 2", "wallet drained", "go", "reset"],
    ["session-0 batch 1", "sends refused", "go", "reopen"],
    ["session-0 batch 1", "quotes refused", "go", "reopen"],
    ["deposit", "reopen", "members altered", "go"],
    ["deposit", "reset", "inputs mutated", "go"],
    ["session-2 batch 1", "reopen", "second tab", "go"],
    ["session-2 batch 1", "+71h", "go", "+80h"],
  ];

  it.each(triples)("rejecting %s, then %s, %s and %s", async (rejection, ...actions) => {
    expect(await play("cash", rejection, actions)).toEqual([]);
    expect(await play("credits", rejection, actions)).toEqual([]);
  });
});

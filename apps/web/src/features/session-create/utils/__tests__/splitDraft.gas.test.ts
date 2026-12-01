import { describe, expect, it } from "vitest";

import { outcomeDraft, sessionDraft } from "../../__tests__/support/drafts";
import { partQuestions } from "../../__tests__/support/wideDraft";
import { assessDraft } from "../assessDraft";
import { MAX_SESSION_OUTCOMES, PARENT_GAS_BUDGET, parentGasEstimate, splitDraft, splitVerdict } from "../splitDraft";

const NOW = new Date(Date.UTC(2026, 11, 1, 12));

/** `count` outcomes whose labels are `length` characters long, with tokens EV1, EV2… */
function outcomesOf(count: number, length: number) {
  return Array.from({ length: count }, (_, i) =>
    outcomeDraft({
      id: `o${i}`,
      label: `Event ${i + 1} ${"x".repeat(length)}`.slice(0, length),
      token: `EV${i + 1}`,
      tokenTouched: true,
    }),
  );
}

describe("The parent market gas estimate", () => {
  // eth_estimateGas of openPhasedSession on a Gnosis fork, 2026-12-01.
  const MEASURED = [
    { count: 10, length: 20, gas: 4_723_976 },
    { count: 30, length: 20, gas: 12_224_292 },
    { count: 40, length: 20, gas: 15_883_764 },
    { count: 10, length: 40, gas: 5_372_828 },
    { count: 35, length: 40, gas: 16_188_125 },
    { count: 40, length: 40, gas: 18_539_615 },
  ];

  it.each(MEASURED)("covers $count outcomes of $length characters, measured at $gas", ({ count, length, gas }) => {
    const estimate = parentGasEstimate(outcomesOf(count, length));

    expect(estimate).toBeGreaterThanOrEqual(gas);
    expect(estimate).toBeLessThan(gas * 1.1);
  });
});

describe("A draft under the outcome cap whose names are long", () => {
  const longNames = outcomesOf(MAX_SESSION_OUTCOMES - 5, 120);

  it("is split when it is multi-select, each part inside the gas budget", () => {
    const draft = sessionDraft({ multi: true, outcomes: longNames });
    const verdict = splitVerdict(draft);
    if (verdict.kind !== "split") throw new Error(`expected a split, got ${verdict.kind}`);

    const parts = splitDraft(draft, { questions: partQuestions(verdict.parts), groupKey: "k" });

    for (const part of parts) expect(parentGasEstimate(part.draft.outcomes)).toBeLessThanOrEqual(PARENT_GAS_BUDGET);
  });

  it("takes the fewest parts that fit", () => {
    const draft = sessionDraft({ multi: true, outcomes: longNames });
    const verdict = splitVerdict(draft);
    if (verdict.kind !== "split") throw new Error(`expected a split, got ${verdict.kind}`);

    const largerPartOfOneFewer = Math.ceil(longNames.length / (verdict.parts - 1));
    expect(parentGasEstimate(longNames.slice(0, largerPartOfOneFewer))).toBeGreaterThan(PARENT_GAS_BUDGET);
  });

  it("is blocked when it is single-winner, with an issue that holds back the deploy", () => {
    const draft = sessionDraft({ multi: false, outcomes: longNames });

    expect(splitVerdict(draft)).toEqual({ kind: "blocked" });
    expect(assessDraft(draft, NOW).issues.map((issue) => issue.text)).toContainEqual(
      expect.stringContaining("fewer with long names"),
    );
  });
});

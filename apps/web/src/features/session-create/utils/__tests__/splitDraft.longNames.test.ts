import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { outcomeDraft, sessionDraft } from "../../__tests__/support/drafts";
import { partQuestions } from "../../__tests__/support/wideDraft";
import { assessDraft } from "../assessDraft";
import { splitDraft, splitVerdict } from "../splitDraft";

const NOW = new Date(Date.UTC(2026, 11, 1, 12));

const outcomesOf = (lengths: readonly number[]) =>
  lengths.map((length, i) =>
    outcomeDraft({
      id: `o${i}`,
      label: `E${i} ${"x".repeat(length)}`.slice(0, Math.max(length, 3)),
      token: `EV${i + 1}`,
      tokenTouched: true,
    }),
  );

describe("A multi-select draft whose names are too long for parts of two outcomes", () => {
  it("is blocked, with an issue that says the names are too long, rather than split into a one-outcome part", () => {
    const draft = sessionDraft({ multi: true, outcomes: outcomesOf([5, 4, 3_390]) });

    expect(splitVerdict(draft).kind).toBe("blocked");
    const texts = assessDraft(draft, NOW).issues.map((issue) => issue.text);
    expect(texts).toContainEqual(expect.stringContaining("names are too long"));
    expect(texts).not.toContainEqual(expect.stringContaining("single-winner"));
  });

  it("blocks a two-outcome draft over the gas budget instead of splitting it one by one", () => {
    const draft = sessionDraft({ multi: true, outcomes: outcomesOf([3_000, 2_000]) });

    expect(splitVerdict(draft).kind).toBe("blocked");
  });

  it("never splits into a part with fewer than two outcomes", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 3, max: 4_000 }), { minLength: 2, maxLength: 70 }), (lengths) => {
        const draft = sessionDraft({ multi: true, outcomes: outcomesOf(lengths) });
        const verdict = splitVerdict(draft);
        if (verdict.kind !== "split") return;

        const parts = splitDraft(draft, { questions: partQuestions(verdict.parts), groupKey: "k" });
        for (const part of parts) expect(part.draft.outcomes.length).toBeGreaterThanOrEqual(2);
      }),
      { numRuns: 300 },
    );
  });
});

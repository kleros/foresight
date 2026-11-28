import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { toDeployInput, toMetadataInput } from "../../deploy/toDeployInput";
import { assessDraft } from "../assessDraft";
import { MAX_SESSION_OUTCOMES, newGroupKey, splitDraft, splitVerdict, type SplitPart } from "../splitDraft";

const NOW = new Date(Date.UTC(2026, 10, 28, 12));

const AT_CAP = MAX_SESSION_OUTCOMES;
const OVER_CAP = MAX_SESSION_OUTCOMES + 1;

function partsOf(count: number, groupKey = "group-key"): SplitPart[] {
  const draft = wideDraft(count, { multi: true });
  const verdict = splitVerdict(draft);
  if (verdict.kind !== "split") throw new Error(`expected a split offer for ${count} outcomes, got ${verdict.kind}`);
  return splitDraft(draft, { questions: partQuestions(verdict.parts), groupKey });
}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

describe("The outcome cap, for a multi-select draft", () => {
  it("lets a draft at the cap through as one session", () => {
    expect(splitVerdict(wideDraft(AT_CAP, { multi: true }))).toEqual({ kind: "fits" });
  });

  it("offers a split of a draft one over the cap, in at least two parts", () => {
    const verdict = splitVerdict(wideDraft(OVER_CAP, { multi: true }));

    expect(verdict.kind).toBe("split");
    expect(verdict.kind === "split" && verdict.parts).toBeGreaterThanOrEqual(2);
  });

  it("asks one question per part, and gives each part its own", () => {
    const parts = partsOf(OVER_CAP);

    expect(parts.map((part) => part.draft.name)).toEqual(partQuestions(parts.length));
  });

  it("fits every outcome and only those across the parts, each part at or under the cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: OVER_CAP, max: 4 * MAX_SESSION_OUTCOMES }), (count) => {
        const draft = wideDraft(count, { multi: true });
        const verdict = splitVerdict(draft);
        expect(verdict.kind).toBe("split");
        if (verdict.kind !== "split") return;
        expect(verdict.parts).toBeGreaterThanOrEqual(2);

        const questions = partQuestions(verdict.parts);
        const parts = splitDraft(draft, { questions, groupKey: "k" });

        expect(parts).toHaveLength(verdict.parts);
        for (const part of parts) {
          expect(part.draft.outcomes.length).toBeLessThanOrEqual(MAX_SESSION_OUTCOMES);
          expect(part.draft.multi).toBe(true);
        }
        const ids = parts.flatMap((part) => part.draft.outcomes.map((o) => o.id));
        expect([...ids].sort()).toEqual(draft.outcomes.map((o) => o.id).sort());
        expect(parts.map((part) => part.draft.name)).toEqual(questions);
      }),
      { numRuns: 60 },
    );
  });

  it("splits a draft that assesses clean into parts that each assess clean", () => {
    fc.assert(
      fc.property(fc.integer({ min: OVER_CAP, max: 3 * MAX_SESSION_OUTCOMES }), (count) => {
        for (const part of partsOf(count)) {
          expect(assessDraft(part.draft, NOW).issues).toEqual([]);
        }
      }),
      { numRuns: 25 },
    );
  });

  it("never offers a split at or under the cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: AT_CAP }), fc.boolean(), (count, multi) => {
        expect(splitVerdict(wideDraft(count, { multi }))).toEqual({ kind: "fits" });
      }),
    );
  });
});

describe("The outcome cap, for a single-winner draft", () => {
  it("blocks a draft over the cap, with no split", () => {
    expect(splitVerdict(wideDraft(OVER_CAP, { multi: false }))).toEqual({ kind: "blocked" });
  });

  it("blocks every size over the cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: OVER_CAP, max: 4 * MAX_SESSION_OUTCOMES }), (count) => {
        expect(splitVerdict(wideDraft(count, { multi: false }))).toEqual({ kind: "blocked" });
      }),
    );
  });

  it("holds back the deploy over the cap with an issue the draft at the cap does not have", () => {
    const atCap = assessDraft(wideDraft(AT_CAP, { multi: false }), NOW).issues;
    const overCap = assessDraft(wideDraft(OVER_CAP, { multi: false }), NOW).issues;

    expect(atCap).toEqual([]);
    expect(overCap.length).toBeGreaterThan(0);
  });
});

describe("The group a split draft becomes", () => {
  it("puts every part in one group, under the key it was given", () => {
    const parts = partsOf(3 * MAX_SESSION_OUTCOMES, "the-key");

    expect(parts.map((part) => part.group.key)).toEqual(parts.map(() => "the-key"));
  });

  it("numbers the parts from 0 and counts them all", () => {
    fc.assert(
      fc.property(fc.integer({ min: OVER_CAP, max: 4 * MAX_SESSION_OUTCOMES }), (count) => {
        const parts = partsOf(count);

        expect(parts.map((part) => part.group.index)).toEqual(parts.map((_, i) => i));
        expect(parts.every((part) => part.group.count === parts.length)).toBe(true);
      }),
      { numRuns: 40 },
    );
  });

  it("draws its own random key when given none, so the same draft split twice makes two groups", () => {
    const draft = wideDraft(OVER_CAP, { multi: true });
    const verdict = splitVerdict(draft);
    if (verdict.kind !== "split") throw new Error("expected a split offer");
    const questions = partQuestions(verdict.parts);

    const once = splitDraft(draft, { questions });
    const again = splitDraft(draft, { questions });

    expect(once[0]?.group.key).toBeTruthy();
    expect(once.every((part) => part.group.key === once[0]?.group.key)).toBe(true);
    expect(again[0]?.group.key).not.toBe(once[0]?.group.key);
  });

  it("draws a fresh key each time, never one read off the draft", () => {
    const keys = Array.from({ length: 200 }, () => newGroupKey());

    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(key.length).toBeGreaterThan(0);
      expect(utf8Bytes(key)).toBeLessThanOrEqual(64);
    }
  });
});

describe("Each part, reindexed from 0", () => {
  it("numbers its decision outcomes and branches from 0, in the part's own order", () => {
    for (const part of partsOf(2 * MAX_SESSION_OUTCOMES + 5)) {
      const deploy = toDeployInput(part.draft);

      expect(deploy.parent.outcomes).toEqual(part.draft.outcomes.map((o) => o.label));
      expect(deploy.children.map((child) => child.parentOutcomeIndex)).toEqual(part.draft.outcomes.map((_, i) => i));
    }
  });

  it("pairs metadata entry i with the part's outcome i, carried over from the source draft", () => {
    fc.assert(
      fc.property(fc.integer({ min: OVER_CAP, max: 3 * MAX_SESSION_OUTCOMES }), (count) => {
        const source = new Map(wideDraft(count).outcomes.map((o) => [o.id, o]));

        for (const part of partsOf(count)) {
          const children = toMetadataInput(part.draft).children;

          expect(children.map((child) => child.outcomeIndex)).toEqual(part.draft.outcomes.map((_, i) => i));
          part.draft.outcomes.forEach((outcome, i) => {
            const original = source.get(outcome.id);
            expect(original).toBeDefined();
            expect(children[i]).toMatchObject({
              displayName: original?.displayName,
              color: original?.color,
              sections: [original?.detailsMarkdown],
            });
          });
        }
      }),
      { numRuns: 25 },
    );
  });
});

import { describe, expect, it } from "vitest";

import { outcomeDraft } from "../../__tests__/support/drafts";
import { wideDraft } from "../../__tests__/support/wideDraft";
import type { OutcomeDraft, SessionDraft } from "../../types/draft";
import { assessDraft } from "../assessDraft";
import { slugToken } from "../slugToken";
import { MAX_SESSION_OUTCOMES, PARENT_GAS_BUDGET, parentGasEstimate, splitVerdict } from "../splitDraft";

const NOW = new Date("2026-12-01T10:00:00Z");

/** Outcomes as the wizard seeds them from a label: token and display name follow it. */
function labelledOutcomes(count: number, labelLength: number): OutcomeDraft[] {
  return Array.from({ length: count }, (_, i) => {
    const label = `Director ${String(i).padStart(2, "0")} `.padEnd(labelLength, "x");
    expect(label).toHaveLength(labelLength);
    return outcomeDraft({ id: `o${i}`, label, displayName: label, token: slugToken(label) });
  });
}

const draftOf = (count: number, labelLength: number, multi: boolean): SessionDraft =>
  wideDraft(count, { multi, outcomes: labelledOutcomes(count, labelLength) });

/** Outcomes as measured on the fork: tokens EV1, EV2, … set by hand, labels of exactly `labelLength` characters. */
function measuredOutcomes(count: number, labelLength: number): OutcomeDraft[] {
  return labelledOutcomes(count, labelLength).map((o, i) => ({ ...o, token: `EV${i + 1}`, tokenTouched: true }));
}

/** eth_estimateGas of openPhasedSession on the fork, 2026-12-01, by label length then outcome count. */
const MEASURED: Record<number, Record<number, number>> = {
  20: { 10: 4_720_000, 20: 8_440_000, 30: 12_220_000, 35: 14_110_000, 40: 15_880_000 },
  40: { 10: 5_370_000, 20: 9_620_000, 30: 14_040_000, 35: 16_190_000, 40: 18_540_000 },
};

describe("Splitting a draft by outcome count and estimated parent gas", () => {
  it("A1 offers a multi-select draft the fewest parts that fit both the outcome cap and the gas budget", () => {
    expect(MAX_SESSION_OUTCOMES).toBe(30);
    expect(PARENT_GAS_BUDGET).toBe(13_000_000);

    // 30 outcomes with short labels fits.
    expect(splitVerdict(wideDraft(30, { multi: true }))).toEqual({ kind: "fits" });

    // 31 splits, into two.
    expect(splitVerdict(wideDraft(31, { multi: true }))).toEqual({ kind: "split", parts: 2 });

    // 25 outcomes with 120-character labels is under the cap but over the gas budget, and splits.
    const longLabels = draftOf(25, 120, true);
    expect(parentGasEstimate(longLabels.outcomes)).toBeGreaterThan(PARENT_GAS_BUDGET);
    const verdict = splitVerdict(longLabels);
    expect(verdict.kind).toBe("split");
    if (verdict.kind !== "split") return;
    expect(verdict.parts).toBe(2);

    // Fewest parts: n even parts fit, n - 1 do not.
    const largestPart = (parts: number) => longLabels.outcomes.slice(0, Math.ceil(25 / parts));
    expect(parentGasEstimate(largestPart(verdict.parts))).toBeLessThanOrEqual(PARENT_GAS_BUDGET);
    expect(parentGasEstimate(largestPart(verdict.parts - 1))).toBeGreaterThan(PARENT_GAS_BUDGET);
  });

  it("A2 estimates parent gas at or above each measured figure and less than 10% above it", () => {
    const misses: string[] = [];
    for (const [labelLength, byCount] of Object.entries(MEASURED)) {
      for (const [count, measured] of Object.entries(byCount)) {
        const estimate = parentGasEstimate(measuredOutcomes(Number(count), Number(labelLength)));
        if (!(estimate >= measured && estimate < measured * 1.1)) {
          misses.push(`${count} outcomes x ${labelLength} chars: estimate ${estimate}, measured ${measured}`);
        }
      }
    }
    expect(misses).toEqual([]);
  });

  it("A3 blocks a single-winner draft over either limit, saying names are counted", () => {
    const overCap = wideDraft(31, { multi: false });
    const overGas = draftOf(25, 120, false);

    for (const draft of [overCap, overGas]) {
      expect(splitVerdict(draft)).toEqual({ kind: "blocked" });
      const texts = assessDraft(draft, NOW).issues.map((i) => i.text);
      expect(texts).toContainEqual(expect.stringContaining("fewer with long names"));
    }

    // Within both limits, nothing is blocked and no such issue is raised.
    const fits = wideDraft(30, { multi: false });
    expect(splitVerdict(fits)).toEqual({ kind: "fits" });
    expect(assessDraft(fits, NOW).issues.map((i) => i.text)).not.toContainEqual(
      expect.stringContaining("fewer with long names"),
    );
  });
});

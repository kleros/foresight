import type { SessionGroupRef } from "@foresight/session-metadata";

import { branchToken } from "./branchFields";
import { tokenByteLength } from "./slugToken";
import type { OutcomeDraft, SessionDraft } from "../types/draft";

/** Outcomes per session, however short their names. */
export const MAX_SESSION_OUTCOMES = 30;

/**
 * Gas of the multi-categorical parent market transaction, fitted on a Gnosis fork
 * (2026-12-01): 40 outcomes took 15.9M with 20-character labels and 18.5M with 40.
 */
const PARENT_GAS_FIXED = 1_000_000;
const PARENT_GAS_PER_OUTCOME = 305_000;
const PARENT_GAS_PER_BYTE = 3_400;

/** About three quarters of a Gnosis block (~17M), so a wallet's margin over the estimate still fits. */
export const PARENT_GAS_BUDGET = 13_000_000;

/** Label and token bytes are both written per outcome. */
export const parentGasEstimate = (outcomes: readonly OutcomeDraft[]): number =>
  outcomes.reduce(
    (gas, o) =>
      gas +
      PARENT_GAS_PER_OUTCOME +
      PARENT_GAS_PER_BYTE * (tokenByteLength(o.label.trim()) + tokenByteLength(branchToken(o))),
    PARENT_GAS_FIXED,
  );

const fitsOneSession = (outcomes: readonly OutcomeDraft[]) =>
  outcomes.length <= MAX_SESSION_OUTCOMES && parentGasEstimate(outcomes) <= PARENT_GAS_BUDGET;

export const LONG_NAMES_ISSUE =
  "The outcome names are too long to split into sessions of at least two outcomes each. Shorten the longest ones.";

export type SplitOfferVariant = "inline" | "dialog";

/** Which split offer /create shows. */
export const SPLIT_OFFER_VARIANT: SplitOfferVariant = "inline";

/** `longNames`: no even split leaves every part two outcomes inside the gas budget. */
export type SplitVerdict = { kind: "fits" } | { kind: "split"; parts: number } | { kind: "blocked"; longNames?: true };

/** One session of a split draft, and its place in the group. */
export type SplitPart = {
  draft: SessionDraft;
  group: SessionGroupRef;
};

/** A single-winner decision split in two is two winners, so only a multi-select draft splits. */
export const splitVerdict = (draft: SessionDraft): SplitVerdict => {
  const parts = partCount(draft.outcomes);
  if (parts === 1) return { kind: "fits" };
  if (!draft.multi) return { kind: "blocked" };
  if (parts === undefined) return { kind: "blocked", longNames: true };
  return { kind: "split", parts };
};

/** The fewest even parts that each fit one session with at least two outcomes, a decision's minimum. */
function partCount(outcomes: readonly OutcomeDraft[]): number | undefined {
  if (outcomes.length < 2) return 1;
  const most = Math.floor(outcomes.length / 2);
  for (let parts = Math.ceil(outcomes.length / MAX_SESSION_OUTCOMES); parts <= most; parts++) {
    if (partition(outcomes, parts).every(fitsOneSession)) return parts;
  }
  return undefined;
}

/** 32 hex characters, inside the indexer's 64-byte cap on a group key. */
const GROUP_KEY_BYTES = 16;

export const newGroupKey = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(GROUP_KEY_BYTES));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** Sizes differing by at most one, the larger first, in outcome order. */
function partition<T>(items: readonly T[], parts: number): T[][] {
  const base = Math.floor(items.length / parts);
  const larger = items.length % parts;
  let start = 0;
  return Array.from({ length: parts }, (_, i) => {
    const size = base + (i < larger ? 1 : 0);
    start += size;
    return items.slice(start - size, start);
  });
}

/** Without a `groupKey`, draws one with `newGroupKey`. */
export const splitDraft = (draft: SessionDraft, args: { questions: string[]; groupKey?: string }): SplitPart[] => {
  const verdict = splitVerdict(draft);
  if (verdict.kind !== "split") throw new Error("Only a multi-select draft too large for one session is split.");
  if (args.questions.length !== verdict.parts) {
    throw new Error(`This draft splits into ${verdict.parts} sessions, so it needs ${verdict.parts} questions.`);
  }

  const key = args.groupKey ?? newGroupKey();
  const title = draft.title.trim() || draft.name.trim();

  return partition(draft.outcomes, verdict.parts).map((outcomes, index) => ({
    draft: { ...draft, name: args.questions[index] ?? "", outcomes },
    group: { key, title, index, count: verdict.parts },
  }));
};

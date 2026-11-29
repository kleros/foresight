import type { SessionGroupRef } from "@foresight/session-metadata";

import type { SessionDraft } from "../types/draft";

/** Outcomes per session. Provisional until gas per outcome is measured. */
export const MAX_SESSION_OUTCOMES = 40;

export type SplitOfferVariant = "inline" | "dialog";

/** Which split offer /create shows. */
export const SPLIT_OFFER_VARIANT: SplitOfferVariant = "inline";

export type SplitVerdict = { kind: "fits" } | { kind: "split"; parts: number } | { kind: "blocked" };

/** One session of a split draft, and its place in the group. */
export type SplitPart = {
  draft: SessionDraft;
  group: SessionGroupRef;
};

/** A single-winner decision split in two is two winners, so only a multi-select draft splits. */
export const splitVerdict = (draft: SessionDraft): SplitVerdict => {
  const count = draft.outcomes.length;
  if (count <= MAX_SESSION_OUTCOMES) return { kind: "fits" };
  if (!draft.multi) return { kind: "blocked" };
  return { kind: "split", parts: Math.ceil(count / MAX_SESSION_OUTCOMES) };
};

/** 32 hex characters, inside the indexer's 64-byte cap on a group key. */
const GROUP_KEY_BYTES = 16;

export const newGroupKey = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(GROUP_KEY_BYTES));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** Sizes differing by at most one, the larger first, in outcome order. */
function partSizes(count: number, parts: number): number[] {
  const base = Math.floor(count / parts);
  const larger = count % parts;
  return Array.from({ length: parts }, (_, i) => base + (i < larger ? 1 : 0));
}

/** Without a `groupKey`, draws one with `newGroupKey`. */
export const splitDraft = (draft: SessionDraft, args: { questions: string[]; groupKey?: string }): SplitPart[] => {
  const verdict = splitVerdict(draft);
  if (verdict.kind !== "split") throw new Error("Only a multi-select draft over the outcome cap is split.");
  if (args.questions.length !== verdict.parts) {
    throw new Error(`This draft splits into ${verdict.parts} sessions, so it needs ${verdict.parts} questions.`);
  }

  const key = args.groupKey ?? newGroupKey();
  const title = draft.title.trim() || draft.name.trim();
  let start = 0;

  return partSizes(draft.outcomes.length, verdict.parts).map((size, index) => {
    const outcomes = draft.outcomes.slice(start, start + size);
    start += size;
    return {
      draft: { ...draft, name: args.questions[index] ?? "", outcomes },
      group: { key, title, index, count: verdict.parts },
    };
  });
};

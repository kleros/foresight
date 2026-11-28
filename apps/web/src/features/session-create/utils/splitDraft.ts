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

/** A single-winner decision pays one outcome, so splitting it would change what it asks. */
export const splitVerdict = (draft: SessionDraft): SplitVerdict => {
  const count = draft.outcomes.length;
  if (count <= MAX_SESSION_OUTCOMES) return { kind: "fits" };
  if (!draft.multi) return { kind: "blocked" };
  return { kind: "split", parts: Math.ceil(count / MAX_SESSION_OUTCOMES) };
};

/** Sizes of `parts` contiguous parts that differ by at most one, so no part is left with a single outcome. */
export const partSizes = (count: number, parts: number): number[] =>
  Array.from({ length: parts }, (_, i) => Math.floor(count / parts) + (i < count % parts ? 1 : 0));

export const splitDraft = (draft: SessionDraft, args: { questions: string[]; groupKey?: string }): SplitPart[] => {
  const verdict = splitVerdict(draft);
  if (verdict.kind !== "split") throw new Error("This draft is not one that splits.");
  if (args.questions.length !== verdict.parts) {
    throw new Error(`The split has ${verdict.parts} parts and ${args.questions.length} questions.`);
  }

  const key = args.groupKey ?? newGroupKey();
  const sizes = partSizes(draft.outcomes.length, verdict.parts);

  let start = 0;
  return args.questions.map((question, index) => {
    const outcomes = draft.outcomes.slice(start, start + (sizes[index] ?? 0));
    start += outcomes.length;
    return {
      draft: { ...draft, name: question, outcomes },
      group: { key, title: draft.title.trim(), index, count: verdict.parts },
    };
  });
};

export const newGroupKey = (): string => crypto.randomUUID();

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

export const splitVerdict = (draft: SessionDraft): SplitVerdict => {
  const count = draft.outcomes.length;
  if (count <= MAX_SESSION_OUTCOMES) return { kind: "fits" };
  // A single-winner market split in two would pay a winner in each part.
  if (!draft.multi) return { kind: "blocked" };
  return { kind: "split", parts: Math.ceil(count / MAX_SESSION_OUTCOMES) };
};

/** Contiguous runs of outcome indices, as even as the part count allows. */
function partRanges(count: number, parts: number): Array<[number, number]> {
  const base = Math.floor(count / parts);
  const extra = count % parts;
  const ranges: Array<[number, number]> = [];
  let start = 0;
  for (let i = 0; i < parts; i += 1) {
    const size = base + (i < extra ? 1 : 0);
    ranges.push([start, start + size]);
    start += size;
  }
  return ranges;
}

/**
 * The outcome ids each part would hold, in order, or null when the draft is not split.
 * Two drafts with the same layout split into the same parts.
 */
export function splitLayout(draft: SessionDraft): string | null {
  const verdict = splitVerdict(draft);
  if (verdict.kind !== "split") return null;
  return JSON.stringify(
    partRanges(draft.outcomes.length, verdict.parts).map(([from, to]) =>
      draft.outcomes.slice(from, to).map((o) => o.id),
    ),
  );
}

/** Without a `groupKey`, draws one with `newGroupKey`. */
export const splitDraft = (draft: SessionDraft, args: { questions: string[]; groupKey?: string }): SplitPart[] => {
  const verdict = splitVerdict(draft);
  if (verdict.kind !== "split") throw new Error("This draft fits one session, so it is not split.");
  if (args.questions.length !== verdict.parts) {
    throw new Error(`The split has ${verdict.parts} parts but ${args.questions.length} questions.`);
  }

  const key = args.groupKey ?? newGroupKey();
  const title = draft.title.trim() || draft.name.trim();
  return partRanges(draft.outcomes.length, verdict.parts).map(([from, to], index) => ({
    draft: { ...draft, name: args.questions[index] ?? "", outcomes: draft.outcomes.slice(from, to) },
    group: { key, title, index, count: verdict.parts },
  }));
};

function randomHex(bytes: number): string {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return Array.from(values, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 32 hex characters; the indexer accepts keys up to 64 bytes. */
export const newGroupKey = (): string => randomHex(16);

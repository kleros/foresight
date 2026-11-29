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

export const splitVerdict: (draft: SessionDraft) => SplitVerdict = () => {
  throw new Error("not implemented");
};

/** Without a `groupKey`, draws one with `newGroupKey`. */
export const splitDraft: (
  draft: SessionDraft,
  args: { questions: string[]; groupKey?: string },
) => SplitPart[] = () => {
  throw new Error("not implemented");
};

export const newGroupKey: () => string = () => {
  throw new Error("not implemented");
};

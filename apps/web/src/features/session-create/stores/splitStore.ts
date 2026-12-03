import { create } from "zustand";

import type { SessionDraft } from "../types/draft";
import { splitVerdict } from "../utils/splitDraft";

/**
 * The questions a creator confirmed for a split, one per part. Not persisted: a
 * group in flight keeps its own copy, frozen with its partition.
 */
type SplitState = {
  questions: string[] | null;
  confirmedShape: string | null;
  confirm: (questions: string[], draft: SessionDraft) => void;
  clear: () => void;
};

/** What the confirmed questions were asked of: the decision and which outcome sits in which part. */
const splitShape = (draft: SessionDraft): string =>
  JSON.stringify([draft.name.trim(), draft.multi, draft.outcomes.map((o) => [o.id, o.label.trim()])]);

export function confirmedSplitQuestions(state: SplitState, draft: SessionDraft): string[] | null {
  const verdict = splitVerdict(draft);
  return state.confirmedShape === splitShape(draft) &&
    verdict.kind === "split" &&
    state.questions?.length === verdict.parts
    ? state.questions
    : null;
}

export const useSplitStore = create<SplitState>((set) => ({
  questions: null,
  confirmedShape: null,
  confirm: (questions, draft) => set({ questions: [...questions], confirmedShape: splitShape(draft) }),
  clear: () => set({ questions: null, confirmedShape: null }),
}));

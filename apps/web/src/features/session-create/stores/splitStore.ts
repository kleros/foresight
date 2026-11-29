import { create } from "zustand";

import type { SessionDraft } from "../types/draft";
import { splitVerdict } from "../utils/splitDraft";

/**
 * The questions a creator confirmed for a split, one per part. Not persisted: a
 * group in flight keeps its own copy, frozen with its partition.
 */
type SplitState = {
  questions: string[] | null;
  confirmedDraft: SessionDraft | null;
  confirm: (questions: string[], draft: SessionDraft) => void;
  clear: () => void;
};

export function confirmedSplitQuestions(state: SplitState, draft: SessionDraft): string[] | null {
  const verdict = splitVerdict(draft);
  // Draft edits replace the object, even when the number of split parts stays the same.
  return state.confirmedDraft === draft && verdict.kind === "split" && state.questions?.length === verdict.parts
    ? state.questions
    : null;
}

export const useSplitStore = create<SplitState>((set) => ({
  questions: null,
  confirmedDraft: null,
  confirm: (questions, draft) => set({ questions: [...questions], confirmedDraft: draft }),
  clear: () => set({ questions: null, confirmedDraft: null }),
}));

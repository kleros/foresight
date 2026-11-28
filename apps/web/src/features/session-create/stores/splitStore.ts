import { create } from "zustand";

import { useDraftStore } from "./draftStore";
import type { SessionDraft } from "../types/draft";
import { splitLayout } from "../utils/splitDraft";

/** Questions the creator confirmed, and the outcome layout they were written for. */
type TakenSplit = { questions: string[]; layout: string };

/** The split taken in the draft step, for the deploy step to deploy. Not persisted. */
export const useSplitStore = create<{
  taken: TakenSplit | null;
  take: (draft: SessionDraft, questions: string[]) => void;
  withdraw: () => void;
}>((set) => ({
  taken: null,
  take: (draft, questions) => {
    const layout = splitLayout(draft);
    set({ taken: layout === null ? null : { questions, layout } });
  },
  withdraw: () => set({ taken: null }),
}));

/** The confirmed questions, while the draft still splits into the parts they were written for. */
export function takenQuestions(taken: TakenSplit | null, draft: SessionDraft): string[] | null {
  const layout = splitLayout(draft);
  return taken && layout !== null && taken.layout === layout ? taken.questions : null;
}

// Withdrawn for good once the outcomes stop splitting the way the questions were written for.
useDraftStore.subscribe(({ draft }) => {
  const { taken, withdraw } = useSplitStore.getState();
  if (taken && splitLayout(draft) !== taken.layout) withdraw();
});

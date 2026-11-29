import { create } from "zustand";

/**
 * The questions a creator confirmed for a split, one per part. Not persisted: a
 * group in flight keeps its own copy, frozen with its partition.
 */
type SplitState = {
  questions: string[] | null;
  confirm: (questions: string[]) => void;
  clear: () => void;
};

export const useSplitStore = create<SplitState>((set) => ({
  questions: null,
  confirm: (questions) => set({ questions: [...questions] }),
  clear: () => set({ questions: null }),
}));

import { branchColor } from "@/utils/branchColor";

import { outcomeDraft, sessionDraft } from "./drafts";
import type { SessionDraft } from "../../types/draft";

/**
 * A valid draft with `count` outcomes, each with its own label, token and colour,
 * so that the outcome count is the only thing an assessment can object to.
 */
export function wideDraft(count: number, overrides: Partial<SessionDraft> = {}): SessionDraft {
  return sessionDraft({
    outcomes: Array.from({ length: count }, (_, i) =>
      outcomeDraft({
        id: `o${i}`,
        label: `Director ${i}`,
        displayName: `Director number ${i}`,
        color: branchColor(i),
        detailsMarkdown: `Biography of director ${i}`,
      }),
    ),
    ...overrides,
  });
}

/** One question per part, each a valid oracle question. */
export const partQuestions = (parts: number): string[] =>
  Array.from({ length: parts }, (_, i) => `Which director, shortlist ${i + 1}?`);

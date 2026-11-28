import { useEffect, useRef, useState } from "react";

import type { SessionDraft } from "../types/draft";
import { splitVerdict } from "../utils/splitDraft";

type TakenSplit = { questions: string[]; outcomeIds: string[] };

const outcomeIdsOf = (draft: SessionDraft) => draft.outcomes.map((o) => o.id);

/** Questions are written for the outcomes each part held when they were taken. */
export function splitStillHolds(draft: SessionDraft, taken: TakenSplit): boolean {
  const verdict = splitVerdict(draft);
  const ids = outcomeIdsOf(draft);
  return (
    verdict.kind === "split" &&
    verdict.parts === taken.questions.length &&
    ids.length === taken.outcomeIds.length &&
    ids.every((id, i) => id === taken.outcomeIds[i])
  );
}

/**
 * The split questions the creator confirmed, dropped for good as soon as the
 * outcomes move under them, so returning to the same outcomes asks again.
 */
export function useTakenSplit(draft: SessionDraft): {
  questions: string[] | null;
  take: (questions: string[] | null) => void;
} {
  const [taken, setTaken] = useState<TakenSplit | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const holds = taken !== null && splitStillHolds(draft, taken);
  useEffect(() => {
    if (taken && !holds) setTaken(null);
  }, [taken, holds]);

  const take = (questions: string[] | null) =>
    setTaken(questions ? { questions, outcomeIds: outcomeIdsOf(draftRef.current) } : null);

  return { questions: holds ? taken.questions : null, take };
}

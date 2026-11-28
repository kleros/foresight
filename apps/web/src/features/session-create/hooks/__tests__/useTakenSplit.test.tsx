import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { SessionDraft } from "../../types/draft";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { useTakenSplit } from "../useTakenSplit";

const OVER_CAP = MAX_SESSION_OUTCOMES + 1;
const QUESTIONS = partQuestions(2);

function takenOver(draft: SessionDraft) {
  const hook = renderHook(({ draft: d }) => useTakenSplit(d), { initialProps: { draft } });
  act(() => hook.result.current.take(QUESTIONS));
  return hook;
}

const moveFirstToEnd = (draft: SessionDraft): SessionDraft => ({
  ...draft,
  outcomes: [...draft.outcomes.slice(1), draft.outcomes[0]!],
});

describe("A taken split", () => {
  it("holds while the outcomes under it stay as they were", () => {
    const draft = wideDraft(OVER_CAP, { multi: true });
    const hook = takenOver(draft);

    hook.rerender({ draft: { ...draft, title: "Another title" } });

    expect(hook.result.current.questions).toEqual(QUESTIONS);
  });

  it("is dropped when an outcome moves to another part, and stays dropped when it moves back", () => {
    const draft = wideDraft(OVER_CAP, { multi: true });
    const hook = takenOver(draft);

    hook.rerender({ draft: moveFirstToEnd(draft) });
    expect(hook.result.current.questions).toBeNull();

    hook.rerender({ draft });
    expect(hook.result.current.questions).toBeNull();
  });

  it("is dropped when the part count stays but the ranges shift", () => {
    const count = 2 * MAX_SESSION_OUTCOMES + 1;
    const draft = wideDraft(count, { multi: true });
    const hook = renderHook(({ draft: d }) => useTakenSplit(d), { initialProps: { draft } });
    act(() => hook.result.current.take(partQuestions(3)));

    const more = wideDraft(count + 4, { multi: true });
    hook.rerender({ draft: more });

    expect(hook.result.current.questions).toBeNull();
  });

  it("is dropped by turning multi-select off, and not armed again by turning it back on", () => {
    const draft = wideDraft(OVER_CAP, { multi: true });
    const hook = takenOver(draft);

    hook.rerender({ draft: { ...draft, multi: false } });
    hook.rerender({ draft });

    expect(hook.result.current.questions).toBeNull();
  });

  it("is dropped when taken back", () => {
    const hook = takenOver(wideDraft(OVER_CAP, { multi: true }));

    act(() => hook.result.current.take(null));

    expect(hook.result.current.questions).toBeNull();
  });
});

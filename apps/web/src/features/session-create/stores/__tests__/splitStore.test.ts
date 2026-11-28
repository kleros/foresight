import { beforeEach, describe, expect, it } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { MAX_SESSION_OUTCOMES, splitLayout } from "../../utils/splitDraft";
import { useDraftStore } from "../draftStore";
import { takenQuestions, useSplitStore } from "../splitStore";

const OVER = MAX_SESSION_OUTCOMES + 2;

beforeEach(() => {
  useDraftStore.setState({ draft: wideDraft(OVER, { multi: true }) });
  useSplitStore.getState().withdraw();
});

describe("The confirmed split", () => {
  it("answers only for the outcome layout its questions were written for", () => {
    const draft = useDraftStore.getState().draft;
    const other = { ...draft, outcomes: draft.outcomes.slice(1) };

    expect(takenQuestions({ questions: partQuestions(2), layout: splitLayout(draft)! }, draft)).toEqual(
      partQuestions(2),
    );
    expect(takenQuestions({ questions: partQuestions(2), layout: splitLayout(other)! }, draft)).toBeNull();
    expect(takenQuestions(null, draft)).toBeNull();
  });

  it("is withdrawn when an outcome edit moves the parts", () => {
    useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2));
    expect(useSplitStore.getState().taken).not.toBeNull();

    useDraftStore.getState().removeOutcome(useDraftStore.getState().draft.outcomes[0]!.id);

    expect(useSplitStore.getState().taken).toBeNull();
  });

  it("keeps its questions through an edit that leaves the parts as they were", () => {
    useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2));

    useDraftStore.getState().setDraftField("title", "Another title");

    expect(useSplitStore.getState().taken?.questions).toEqual(partQuestions(2));
  });
});

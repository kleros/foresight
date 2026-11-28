import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { useDraftStore } from "../../stores/draftStore";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { ParentMarketStep } from "../ParentMarketStep";

vi.mock("../../utils/splitDraft", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/splitDraft")>()),
  SPLIT_OFFER_VARIANT: "inline",
}));

const PART_FIELD = /part \d+/i;

beforeEach(() => {
  localStorage.clear();
  useDraftStore.setState({ draft: wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true }) });
});

describe("The draft step's inline split", () => {
  it("hands the taken questions up, and takes them back on the next edit", async () => {
    const onSplit = vi.fn();
    render(
      <ParentMarketStep
        assessment={draftAssessment()}
        active
        now={new Date(Date.UTC(2026, 10, 28, 12))}
        zone="UTC"
        onSplit={onSplit}
      />,
    );
    const questions = partQuestions(2);
    const fields = screen.getAllByRole("textbox", { name: PART_FIELD });
    for (const [i, field] of fields.entries()) await userEvent.type(field, questions[i]!);
    await userEvent.click(screen.getByRole("button", { name: /split/i }));
    expect(onSplit).toHaveBeenLastCalledWith(questions);

    await userEvent.clear(fields[0]!);

    expect(onSplit).toHaveBeenLastCalledWith(null);
  });
});

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { MAX_SESSION_OUTCOMES, splitVerdict } from "../../utils/splitDraft";
import { SplitOffer } from "../SplitOffer";

const PART_FIELD = /part \d+/i;
const SPLIT_BUTTON = /^split into \d+ sessions$/i;
const OVER_CAP = MAX_SESSION_OUTCOMES + 1;

describe("The inline split offer for confirmed questions", () => {
  it("A2 shows 'Split confirmed' and no split button while its fields match, and brings the button back after an edit", () => {
    const draft = wideDraft(OVER_CAP, { multi: true });
    const verdict = splitVerdict(draft);
    if (verdict.kind !== "split") throw new Error("expected a split");
    const questions = partQuestions(verdict.parts);

    render(
      <SplitOffer variant="inline" draft={draft} onConfirm={vi.fn()} initial={questions} confirmed={questions} />,
    );

    const fields = screen.getAllByRole("textbox", { name: PART_FIELD });
    expect(fields.map((f) => (f as HTMLInputElement).value)).toEqual(questions);
    expect(screen.getByText(/Split confirmed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: SPLIT_BUTTON })).toBeNull();

    fireEvent.change(fields[0]!, { target: { value: "Which director, first list?" } });

    expect(screen.getByRole("button", { name: SPLIT_BUTTON })).toBeInTheDocument();
    expect(screen.queryByText(/Split confirmed/)).toBeNull();
  });
});

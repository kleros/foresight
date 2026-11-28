import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { MAX_SESSION_OUTCOMES, splitVerdict, type SplitOfferVariant } from "../../utils/splitDraft";
import { SplitOffer } from "../SplitOffer";

/** Each part's question field is labelled with its part number. */
const PART_FIELD = /part \d+/i;
const SPLIT_BUTTON = /split/i;

const OVER_CAP = MAX_SESSION_OUTCOMES + 1;

function partCount(count: number): number {
  const verdict = splitVerdict(wideDraft(count, { multi: true }));
  if (verdict.kind !== "split") throw new Error(`expected a split offer for ${count} outcomes`);
  return verdict.parts;
}

async function answerEveryPart(fields: HTMLElement[]) {
  const questions = partQuestions(fields.length);
  for (const [i, field] of fields.entries()) {
    await userEvent.clear(field);
    await userEvent.type(field, questions[i]!);
  }
  return questions;
}

describe.each<SplitOfferVariant>(["inline", "dialog"])("The %s split offer", (variant) => {
  it("asks one question per part of a multi-select draft over the cap", () => {
    render(<SplitOffer variant={variant} draft={wideDraft(OVER_CAP, { multi: true })} onConfirm={vi.fn()} />);

    expect(screen.getAllByRole("textbox", { name: PART_FIELD })).toHaveLength(partCount(OVER_CAP));
    expect(screen.getByRole("button", { name: SPLIT_BUTTON })).toBeInTheDocument();
  });

  it("asks three questions of a draft that splits in three", () => {
    const count = 2 * MAX_SESSION_OUTCOMES + 1;
    render(<SplitOffer variant={variant} draft={wideDraft(count, { multi: true })} onConfirm={vi.fn()} />);

    expect(screen.getAllByRole("textbox", { name: PART_FIELD })).toHaveLength(partCount(count));
  });

  it("hands back the creator's questions, in part order, once confirmed", async () => {
    const onConfirm = vi.fn();
    render(<SplitOffer variant={variant} draft={wideDraft(OVER_CAP, { multi: true })} onConfirm={onConfirm} />);

    const questions = await answerEveryPart(screen.getAllByRole("textbox", { name: PART_FIELD }));
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: SPLIT_BUTTON }));

    expect(onConfirm).toHaveBeenCalledWith(questions);
  });

  it("offers nothing for a multi-select draft at the cap", () => {
    render(
      <SplitOffer variant={variant} draft={wideDraft(MAX_SESSION_OUTCOMES, { multi: true })} onConfirm={vi.fn()} />,
    );

    expect(screen.queryAllByRole("textbox", { name: PART_FIELD })).toHaveLength(0);
    expect(screen.queryByRole("button", { name: SPLIT_BUTTON })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("blocks a single-winner draft over the cap, naming the cap, with no split to take", () => {
    render(<SplitOffer variant={variant} draft={wideDraft(OVER_CAP, { multi: false })} onConfirm={vi.fn()} />);

    expect(document.body).toHaveTextContent(String(MAX_SESSION_OUTCOMES));
    expect(screen.queryAllByRole("textbox", { name: PART_FIELD })).toHaveLength(0);
    expect(screen.queryByRole("button", { name: SPLIT_BUTTON })).toBeNull();
  });
});

describe("The inline split offer", () => {
  it("sits in the page rather than over it", () => {
    render(<SplitOffer variant="inline" draft={wideDraft(OVER_CAP, { multi: true })} onConfirm={vi.fn()} />);

    expect(screen.getAllByRole("textbox", { name: PART_FIELD }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("The split confirm dialog", () => {
  it("asks its questions inside a dialog", () => {
    render(<SplitOffer variant="dialog" draft={wideDraft(OVER_CAP, { multi: true })} onConfirm={vi.fn()} />);

    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getAllByRole("textbox", { name: PART_FIELD })).toHaveLength(partCount(OVER_CAP));
    expect(dialog.getByRole("button", { name: SPLIT_BUTTON })).toBeInTheDocument();
  });

  it("can be turned down without splitting", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <SplitOffer
        variant="dialog"
        draft={wideDraft(OVER_CAP, { multi: true })}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /cancel/i }));

    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

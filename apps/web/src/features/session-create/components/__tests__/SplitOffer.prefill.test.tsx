import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { wideDraft } from "../../__tests__/support/wideDraft";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { SplitOffer } from "../SplitOffer";

const draft = wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true, name: "Which director wins?" });

describe("The split offer's questions", () => {
  it("start as the decision's question, numbered by part", () => {
    render(<SplitOffer variant="inline" draft={draft} onConfirm={vi.fn()} />);

    expect(
      screen.getAllByRole("textbox", { name: /part \d+/i }).map((field) => (field as HTMLInputElement).value),
    ).toEqual(["Which director wins? (1 of 2)", "Which director wins? (2 of 2)"]);
  });

  it("confirm as prefilled, or with the creator's edit to one part", async () => {
    const onConfirm = vi.fn();
    render(<SplitOffer variant="inline" draft={draft} onConfirm={onConfirm} />);

    const [first] = screen.getAllByRole("textbox", { name: /part \d+/i });
    await userEvent.clear(first!);
    await userEvent.type(first!, "Which director wins, first shortlist?");
    await userEvent.click(screen.getByRole("button", { name: /split/i }));

    expect(onConfirm).toHaveBeenCalledWith(["Which director wins, first shortlist?", "Which director wins? (2 of 2)"]);
  });

  it("start empty when the decision has no question yet", () => {
    render(<SplitOffer variant="inline" draft={{ ...draft, name: " " }} onConfirm={vi.fn()} />);

    for (const field of screen.getAllByRole("textbox", { name: /part \d+/i })) expect(field).toHaveValue("");
    expect(screen.getByRole("button", { name: /split/i })).toBeDisabled();
  });

  it("show a confirmed split with no button to press, until a question is edited", async () => {
    const confirmed = ["Which director wins? (1 of 2)", "Which director wins? (2 of 2)"];
    render(<SplitOffer variant="inline" draft={draft} confirmed={confirmed} onConfirm={vi.fn()} />);

    expect(screen.getByText("Split confirmed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /split/i })).toBeNull();

    await userEvent.type(screen.getAllByRole("textbox", { name: /part \d+/i })[0]!, " Again");

    expect(screen.queryByText("Split confirmed")).toBeNull();
    expect(screen.getByRole("button", { name: "Split into 2 sessions" })).toBeEnabled();
  });
});

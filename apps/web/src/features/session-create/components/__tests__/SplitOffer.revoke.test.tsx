import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { SplitOffer } from "../SplitOffer";

const PART_FIELD = /part \d+/i;
const OVER_CAP = MAX_SESSION_OUTCOMES + 1;

async function confirmSplit() {
  const questions = partQuestions(2);
  const fields = screen.getAllByRole("textbox", { name: PART_FIELD });
  for (const [i, field] of fields.entries()) await userEvent.type(field, questions[i]!);
  await userEvent.click(screen.getByRole("button", { name: /split/i }));
}

describe("An inline split taken and then edited", () => {
  it("takes the split back on the first edit after it was confirmed", async () => {
    const onRevoke = vi.fn();
    render(
      <SplitOffer
        variant="inline"
        draft={wideDraft(OVER_CAP, { multi: true })}
        onConfirm={vi.fn()}
        onRevoke={onRevoke}
      />,
    );

    await userEvent.type(screen.getAllByRole("textbox", { name: PART_FIELD })[0]!, "x");
    expect(onRevoke).not.toHaveBeenCalled();
    await userEvent.clear(screen.getAllByRole("textbox", { name: PART_FIELD })[0]!);

    await confirmSplit();
    await userEvent.clear(screen.getAllByRole("textbox", { name: PART_FIELD })[0]!);

    expect(onRevoke).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("asks its questions again once the outcomes move between parts", async () => {
    const draft = wideDraft(OVER_CAP, { multi: true });
    const { rerender } = render(<SplitOffer variant="inline" draft={draft} onConfirm={vi.fn()} />);
    await confirmSplit();

    const moved = { ...draft, outcomes: [...draft.outcomes.slice(1), draft.outcomes[0]!] };
    rerender(<SplitOffer variant="inline" draft={moved} onConfirm={vi.fn()} />);

    for (const field of screen.getAllByRole("textbox", { name: PART_FIELD })) expect(field).toHaveValue("");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

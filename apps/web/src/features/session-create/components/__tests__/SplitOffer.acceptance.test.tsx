import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { wideDraft } from "../../__tests__/support/wideDraft";
import { splitVerdict, type SplitOfferVariant } from "../../utils/splitDraft";
import { SplitOffer } from "../SplitOffer";

const PART_FIELD = /part \d+/i;
const SPLIT_BUTTON = /split/i;

describe.each<SplitOfferVariant>(["inline", "dialog"])("The %s split offer", (variant) => {
  it("A4 prefills each part's question as the decision's question with (i of n), editable; no question leaves them empty and the button disabled", async () => {
    const draft = wideDraft(31, { multi: true, name: "Which director wins?" });
    expect(splitVerdict(draft)).toEqual({ kind: "split", parts: 2 });

    const onConfirm = vi.fn();
    const { unmount } = render(<SplitOffer variant={variant} draft={draft} onConfirm={onConfirm} />);

    const fields = screen.getAllByRole<HTMLInputElement>("textbox", { name: PART_FIELD });
    expect(fields.map((f) => f.value)).toEqual(["Which director wins? (1 of 2)", "Which director wins? (2 of 2)"]);

    await userEvent.clear(fields[0]!);
    await userEvent.type(fields[0]!, "Which director, shortlist A?");
    expect(fields[0]!.value).toBe("Which director, shortlist A?");
    await userEvent.click(screen.getByRole("button", { name: SPLIT_BUTTON }));
    expect(onConfirm).toHaveBeenCalledWith(["Which director, shortlist A?", "Which director wins? (2 of 2)"]);
    unmount();

    render(<SplitOffer variant={variant} draft={wideDraft(31, { multi: true, name: "" })} onConfirm={vi.fn()} />);
    const empty = screen.getAllByRole<HTMLInputElement>("textbox", { name: PART_FIELD });
    expect(empty).toHaveLength(2);
    expect(empty.map((f) => f.value)).toEqual(["", ""]);
    expect(screen.getByRole("button", { name: SPLIT_BUTTON })).toBeDisabled();
  });
});

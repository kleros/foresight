import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { outcomeDraft, sessionDraft } from "../../__tests__/support/drafts";
import { SplitOffer } from "../SplitOffer";

describe("The split offer for a multi-select draft whose names are too long to split", () => {
  it("says the names are too long, offers no split, and does not call the draft single-winner", () => {
    const outcomes = [4, 5, 3_390].map((length, i) =>
      outcomeDraft({ id: `o${i}`, label: `E${i} ${"x".repeat(length)}`, token: `EV${i + 1}`, tokenTouched: true }),
    );

    render(<SplitOffer variant="inline" draft={sessionDraft({ multi: true, outcomes })} onConfirm={vi.fn()} />);

    expect(screen.getByText("Outcome names too long")).toBeInTheDocument();
    expect(screen.getByText(/names are too long/)).toBeInTheDocument();
    expect(screen.queryByText(/single-winner/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^split into/i })).toBeNull();
  });
});

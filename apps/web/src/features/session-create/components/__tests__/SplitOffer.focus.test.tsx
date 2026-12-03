import { useState } from "react";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { MAX_SESSION_OUTCOMES, splitVerdict } from "../../utils/splitDraft";
import { SplitOffer } from "../SplitOffer";

const draft = wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true });

function Confirming({ initiallyConfirmed = false }: { initiallyConfirmed?: boolean }) {
  const verdict = splitVerdict(draft);
  const questions = partQuestions(verdict.kind === "split" ? verdict.parts : 0);
  const [confirmed, setConfirmed] = useState<string[] | null>(initiallyConfirmed ? questions : null);
  return (
    <SplitOffer variant="inline" draft={draft} initial={questions} confirmed={confirmed} onConfirm={setConfirmed} />
  );
}

describe("Confirming the inline split", () => {
  it("moves focus to the confirmation and says it in a status region", async () => {
    const user = userEvent.setup();
    render(<Confirming />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();

    screen.getByRole("button", { name: /^split into \d+ sessions$/i }).focus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Split confirmed");
    expect(document.activeElement).not.toBe(document.body);
    expect(status.contains(document.activeElement)).toBe(true);
  });

  it("leaves focus alone when the split was already confirmed on arrival", () => {
    render(<Confirming initiallyConfirmed />);

    expect(screen.getByRole("status")).toHaveTextContent("Split confirmed");
    expect(screen.getByRole("status").contains(document.activeElement)).toBe(false);
  });
});

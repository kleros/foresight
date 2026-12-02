import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AnswerChip } from "../AnswerChip";

describe("AnswerChip", () => {
  it("shortens a long name as the legend does and keeps the full name in its title", () => {
    const long = "Opening keynote: the future of Ethereum research";
    render(<AnswerChip name={long} answer="12" color="#3366ff" />);

    expect(screen.getByText("Opening keyn... |")).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(long))).toBeNull();
    expect(screen.getByTitle(`${long} | 12`)).toBeInTheDocument();
  });

  it("shows a short name whole", () => {
    render(<AnswerChip name="Event 1.2" answer="7" color="#3366ff" />);

    expect(screen.getByText("Event 1.2 |")).toBeInTheDocument();
    expect(screen.getByTitle("Event 1.2 | 7")).toBeInTheDocument();
  });
});

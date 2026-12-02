import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatusChip, type StatusTone } from "../StatusChip";

describe("StatusChip label colour", () => {
  it.each<[StatusTone, string]>([
    ["done", "var(--fs-tone-success-text)"],
    ["none", "var(--fs-text-secondary)"],
  ])("writes the %s label in its text token, not the fill", (tone, color) => {
    render(<StatusChip tone={tone} label="Label" />);

    expect(screen.getByText("Label").style.color).toBe(color);
  });
});

describe("StatusChip content", () => {
  it.each<StatusTone>(["done", "attention", "none"])("draws only the %s label, no icon", (tone) => {
    render(<StatusChip tone={tone} label="Label" />);

    const chip = screen.getByText("Label");
    expect(chip.querySelector(".fs-icon")).toBeNull();
    expect([...chip.childNodes].map((node) => node.nodeType)).toEqual([Node.TEXT_NODE]);
  });

  it("draws the border and fill from its tone token", () => {
    render(<StatusChip tone="attention" label="Label" />);

    const chip = screen.getByText("Label");
    expect(chip.style.borderColor).toBe("var(--fs-tone-info)");
    expect(chip.style.background).toBe("var(--fs-tone-info-bg)");
  });
});

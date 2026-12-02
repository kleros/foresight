import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatusChip, type StatusTone } from "../StatusChip";

describe("StatusChip label colour", () => {
  it.each<[StatusTone, string]>([
    ["done", "var(--fs-tone-success-text)"],
    ["attention", "var(--fs-tone-info)"],
    ["none", "var(--fs-text-secondary)"],
  ])("writes the %s label in its text token, not the fill", (tone, color) => {
    render(<StatusChip tone={tone} label="Label" />);

    expect(screen.getByText("Label").style.color).toBe(color);
  });
});

const TONE_TOKENS: [StatusTone, string][] = [
  ["done", "success"],
  ["attention", "info"],
  ["none", "neutral"],
];

describe("StatusChip label only", () => {
  it("holds its label and no icon in every tone", () => {
    for (const [tone] of TONE_TOKENS) render(<StatusChip tone={tone} label={`${tone} label`} />);

    for (const [tone] of TONE_TOKENS) {
      const chip = screen.getByText(`${tone} label`);
      expect(chip.querySelector(".fs-icon")).toBeNull();
      expect([...chip.childNodes].map((node) => node.textContent)).toEqual([`${tone} label`]);
    }
  });

  it.each(TONE_TOKENS)("fills and borders the %s pill from the %s token", (tone, token) => {
    render(<StatusChip tone={tone} label="Label" />);

    const chip = screen.getByText("Label");
    expect(chip.style.background).toBe(`var(--fs-tone-${token}-bg)`);
    expect(chip.style.borderColor).toBe(`var(--fs-tone-${token})`);
  });
});

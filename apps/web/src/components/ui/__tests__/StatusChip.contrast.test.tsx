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

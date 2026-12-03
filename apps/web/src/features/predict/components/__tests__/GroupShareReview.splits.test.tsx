import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GroupShareReview, type GroupShareRow } from "../GroupShareReview";

const WAD = 10n ** 18n;

const SESSIONS: GroupShareRow[] = [
  { sessionId: "day-1", title: "Day 1", moved: 2 },
  { sessionId: "day-2", title: "Day 2", moved: 2 },
  { sessionId: "day-3", title: "Day 3", moved: 1 },
];

const rowText = (title: string) =>
  screen
    .getAllByRole("listitem")
    .find((row) => within(row).queryByText(title) !== null)!
    .textContent!.replace(/\s+/g, " ");

describe("GroupShareReview's sDAI at risk where credits fund a share (F17)", () => {
  it("counts what a credit-funded share splits, marked as an estimate, and leaves it unsaid while unquoted", () => {
    render(
      <GroupShareReview
        sessions={SESSIONS}
        total={5n * WAD}
        shares={[2n * WAD, 2n * WAD, WAD]}
        collateral={{ symbol: "sDAI", decimals: 18 }}
        onSharesChange={() => {}}
        splits={[
          { amount: (8n * WAD) / 5n, isEstimated: true },
          { amount: undefined, isEstimated: true },
          { amount: WAD, isEstimated: false },
        ]}
      />,
    );

    expect(rowText("Day 1")).toContain("2 estimates, ≈ 0.8 sDAI at risk per event");
    expect(rowText("Day 2")).toContain("2 estimates");
    expect(rowText("Day 2")).not.toContain("at risk");
    expect(rowText("Day 3")).toContain("1 estimate, 1 sDAI at risk per event");
  });
});

import { useState } from "react";

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { GroupShareReview, type GroupShareRow } from "../GroupShareReview";

const WAD = 10n ** 18n;

const SESSIONS: GroupShareRow[] = [
  { sessionId: "day-1", title: "Day 1", moved: 5 },
  { sessionId: "day-2", title: "Day 2", moved: 10 },
  { sessionId: "day-3", title: "Day 3", moved: 4 },
];

function Harness() {
  const [shares, setShares] = useState([(3n * WAD) / 2n, (5n * WAD) / 4n, WAD / 4n]);
  return (
    <GroupShareReview
      sessions={SESSIONS}
      total={3n * WAD}
      shares={shares}
      collateral={{ symbol: "sDAI", decimals: 18 }}
      onSharesChange={setShares}
    />
  );
}

const rowText = (title: string) =>
  screen
    .getAllByRole("listitem")
    .find((row) => within(row).queryByText(title) !== null)!
    .textContent!.replace(/\s+/g, " ");

describe("GroupShareReview's sDAI at risk (A2)", () => {
  it("shows the sDAI at risk per moved event for each share as adjusted", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: /adjust/i }));

    const day1 = screen.getByLabelText(/Day 1/);
    await user.clear(day1);
    await user.type(day1, "1.6");
    await user.tab();

    expect(rowText("Day 1")).toContain("0.32 sDAI at risk per event");
    expect(rowText("Day 2")).toContain("0.125 sDAI at risk per event");
    expect(rowText("Day 3")).toContain("0.0375 sDAI at risk per event");
    expect(rowText("Day 3")).toContain("0.15 sDAI");
  });
});

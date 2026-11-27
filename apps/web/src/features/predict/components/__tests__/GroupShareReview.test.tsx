import { useState } from "react";

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GroupShareReview, type GroupShareRow } from "../GroupShareReview";

const WAD = 10n ** 18n;
const SDAI = { symbol: "sDAI", decimals: 18 };

/** 3 sDAI over three sessions: 1.5, 1.25 and 0.25, at 0.3, 0.125 and 0.0625 per moved event. */
const SESSIONS: GroupShareRow[] = [
  { sessionId: "day-1", title: "Day 1", moved: 5, atRiskPerEvent: (3n * WAD) / 10n },
  { sessionId: "day-2", title: "Day 2", moved: 10, atRiskPerEvent: WAD / 8n },
  { sessionId: "day-3", title: "Day 3", moved: 4, atRiskPerEvent: WAD / 16n },
];
const SHARES = [(3n * WAD) / 2n, (5n * WAD) / 4n, WAD / 4n];

function Harness(props: { sessions: GroupShareRow[]; shares: bigint[]; onSharesChange: (shares: bigint[]) => void }) {
  const [shares, setShares] = useState(props.shares);
  return (
    <GroupShareReview
      sessions={props.sessions}
      total={3n * WAD}
      shares={shares}
      collateral={SDAI}
      onSharesChange={(next) => {
        props.onSharesChange(next);
        setShares(next);
      }}
    />
  );
}

function renderReview(sessions = SESSIONS, shares = SHARES) {
  const onSharesChange = vi.fn();
  render(<Harness sessions={sessions} shares={shares} onSharesChange={onSharesChange} />);
  return onSharesChange;
}

const rowOf = (title: string) => {
  const row = screen.getAllByRole("listitem").find((each) => within(each).queryAllByText(new RegExp(title)).length > 0);
  expect(row).toBeDefined();
  return row!;
};

/** Every text and field value in `row`, space-separated, so a share shown as text or as a read-only field both count. */
function shownIn(row: HTMLElement): string {
  const parts: string[] = [];
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.textContent ?? "");
  row.querySelectorAll("input").forEach((input) => parts.push(input.value));
  return parts.join(" ");
}

/** The field for `title`, which is read-only or absent for the derived last session. */
const fieldOf = (title: string) => screen.queryByLabelText(new RegExp(title)) as HTMLInputElement | null;

const editable = (field: HTMLInputElement | null) => field !== null && !field.readOnly && !field.disabled;

const lastCall = (onSharesChange: ReturnType<typeof vi.fn>) => onSharesChange.mock.calls.at(-1)?.[0] as bigint[];

describe("GroupShareReview (A2)", () => {
  it("shows each session's share and the sDAI at risk per moved event", () => {
    renderReview();

    expect(shownIn(rowOf("Day 1"))).toMatch(/1\.50?\b/);
    expect(shownIn(rowOf("Day 1"))).toMatch(/0\.30?\b/);
    expect(shownIn(rowOf("Day 2"))).toMatch(/1\.25\b/);
    expect(shownIn(rowOf("Day 2"))).toMatch(/0\.125\b/);
    expect(shownIn(rowOf("Day 3"))).toMatch(/0\.25\b/);
    expect(shownIn(rowOf("Day 3"))).toMatch(/0\.0625\b/);
  });

  it("opens a field for every session but the last on Adjust", async () => {
    const user = userEvent.setup();
    renderReview();

    expect(editable(fieldOf("Day 1"))).toBe(false);
    await user.click(screen.getByRole("button", { name: /adjust/i }));

    expect(editable(fieldOf("Day 1"))).toBe(true);
    expect(editable(fieldOf("Day 2"))).toBe(true);
    expect(editable(fieldOf("Day 3"))).toBe(false);
  });

  it("derives the last share so the shares add up to the total", async () => {
    const user = userEvent.setup();
    const onSharesChange = renderReview();
    await user.click(screen.getByRole("button", { name: /adjust/i }));

    await user.clear(fieldOf("Day 2")!);
    await user.type(fieldOf("Day 2")!, "0.5");
    await user.clear(fieldOf("Day 1")!);
    await user.type(fieldOf("Day 1")!, "2");
    await user.tab();

    expect(lastCall(onSharesChange)).toEqual([2n * WAD, WAD / 2n, WAD / 2n]);
    expect(shownIn(rowOf("Day 3"))).toMatch(/0\.50?\b/);
  });

  it("refuses a positive share for a session with no moved event", async () => {
    const user = userEvent.setup();
    const sessions: GroupShareRow[] = [
      { sessionId: "day-1", title: "Day 1", moved: 5, atRiskPerEvent: (3n * WAD) / 10n },
      { sessionId: "day-2", title: "Day 2", moved: 0, atRiskPerEvent: 0n },
      { sessionId: "day-3", title: "Day 3", moved: 4, atRiskPerEvent: (3n * WAD) / 8n },
    ];
    const onSharesChange = renderReview(sessions, [(3n * WAD) / 2n, 0n, (3n * WAD) / 2n]);
    await user.click(screen.getByRole("button", { name: /adjust/i }));

    const field = fieldOf("Day 2");
    if (editable(field)) {
      await user.clear(field!);
      await user.type(field!, "1");
      await user.tab();
      expect(screen.getByRole("alert")).toBeInTheDocument();
    }

    expect(onSharesChange.mock.calls.some(([shares]) => (shares as bigint[])[1]! > 0n)).toBe(false);
    expect(shownIn(rowOf("Day 1"))).toMatch(/1\.50?\b/);
  });
});

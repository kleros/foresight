import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionOption } from "@/features/sessions/types";

import { addresses } from "@/testing/fixtures";

import { OptionCard } from "../OptionCard";

const NAME = "Ada Brooks and the Very Long Coalition of Independent Candidates for the Northern District Assembly";

const option: SessionOption = {
  market: addresses.childMarkets[0],
  outcomeIndex: 1,
  name: NAME,
  color: "#009aff",
  question: "%",
  unit: "%",
  lowerBound: 0,
  upperBound: 100,
  upToken: addresses.upToken,
  invalidToken: addresses.childInvalidToken,
  downToken: addresses.downToken,
  underlyingToken: addresses.underlyingToken,
  blocks: [],
};

function renderResolved() {
  render(
    <OptionCard
      option={option}
      parentMarket={addresses.parentMarket}
      status="resolved"
      marketEstimate={50}
      isMarketPending={false}
      result={{ kind: "waiting" }}
    />,
  );
}

describe("OptionCard title with a result label", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the label on the name's line", () => {
    renderResolved();
    const label = screen.getByText("Waiting for result");
    expect(label).toHaveClass("shrink-0", "whitespace-nowrap");
    expect(label.parentElement).not.toHaveClass("flex-wrap");
    expect(screen.getByTitle(NAME)).toHaveClass("truncate");
  });

  it("keeps the name in the panel until the close transition has run", async () => {
    renderResolved();
    const toggle = screen.getByRole("button", { expanded: false });
    await userEvent.click(toggle);
    expect(screen.getAllByText(NAME)).toHaveLength(2);

    await userEvent.click(toggle);
    expect(screen.getAllByText(NAME)).toHaveLength(2);

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getAllByText(NAME)).toHaveLength(1);
  });
});

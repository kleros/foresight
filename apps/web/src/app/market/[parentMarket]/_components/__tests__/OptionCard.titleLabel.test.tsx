import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionOption } from "@/features/sessions/types";

import type { OptionResult } from "@/utils/sessionResults";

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

const LONG_RESULT = "1,000 thousand tonnes of CO2-equivalent or more";

function renderResolved(result: OptionResult = { kind: "waiting" }) {
  render(
    <OptionCard
      option={option}
      parentMarket={addresses.parentMarket}
      status="resolved"
      marketEstimate={50}
      isMarketPending={false}
      result={result}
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

  it("gives the label the line beside a shortened name, and its own wrapping line when it does not fit", () => {
    renderResolved({ kind: "final", text: LONG_RESULT, share: 1 });
    const heading = screen.getByRole("heading", { level: 3, name: NAME });
    const label = within(heading.parentElement ?? heading).getByText(`Result ${LONG_RESULT}`);
    expect(label).not.toHaveClass("shrink-0");
    expect(label).not.toHaveClass("whitespace-nowrap");
    expect(label.parentElement).toHaveClass("flex-wrap");
    expect(heading).toHaveClass("min-w-0", "grow", "basis-24", "max-w-max");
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

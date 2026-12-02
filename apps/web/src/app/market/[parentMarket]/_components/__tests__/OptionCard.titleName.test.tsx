import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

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

function renderCard() {
  render(
    <OptionCard
      option={option}
      parentMarket={addresses.parentMarket}
      status="trading"
      marketEstimate={50}
      isMarketPending={false}
    />,
  );
}

describe("OptionCard title name", () => {
  it("does not wrap the name in the title", () => {
    renderCard();
    const heading = screen.getByRole("heading", { level: 3, name: NAME });
    expect(heading.className).not.toContain("wrap-break-word");
    expect(screen.getByTitle(NAME)).toHaveClass("truncate");
  });

  it("puts the name in the panel only once the row is open", async () => {
    renderCard();
    expect(screen.getAllByText(NAME)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getAllByText(NAME)).toHaveLength(2);
  });
});

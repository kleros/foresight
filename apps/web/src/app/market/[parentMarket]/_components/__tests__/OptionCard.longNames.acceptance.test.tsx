import type { ReactNode } from "react";

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";

import type { SessionOption } from "@/features/sessions/types";

import { addresses } from "@/testing/fixtures";

import { OptionCard } from "../OptionCard";

const SHORT_NAME = "Ada Brooks";
const LONG_NAME =
  "Ada Brooks and the Very Long Coalition of Independent Candidates for the Northern District Assembly Seat in 2027 Vote Go";

function optionNamed(name: string): SessionOption {
  return {
    market: addresses.childMarkets[0],
    outcomeIndex: 1,
    name,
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
}

type Page = "session" | "group";

const PAGES: readonly Page[] = ["session", "group"];

// The group page fills the title row's aside and the panel's details; the session page leaves both empty.
const PAGE_SLOTS: Record<Page, { aside?: ReactNode; details?: ReactNode }> = {
  session: {},
  group: {
    aside: <span>No liquidity</span>,
    details: <p>Decision price 0.42 sDAI</p>,
  },
};

// Classes and attributes that keep text out of what a sighted reader sees in full.
const NOT_SHOWN_IN_FULL = '[hidden], [aria-hidden="true"], .sr-only, .hidden, .invisible, .truncate, [class*="line-clamp"]';

function renderRow(name: string, page: Page) {
  render(
    <OptionCard
      option={optionNamed(name)}
      parentMarket={addresses.parentMarket}
      status="trading"
      marketEstimate={50}
      isMarketPending={false}
      {...PAGE_SLOTS[page]}
    />,
  );
  const heading = screen.getByRole("heading", { level: 3, name });
  const button = heading.closest("button[aria-expanded]");
  if (!(button instanceof HTMLButtonElement)) throw new Error("the option heading is not inside its row button");
  return { heading, button };
}

function expectTitleHeldToOneLine(name: string, page: Page) {
  const { heading, button } = renderRow(name, page);
  expect(heading).toHaveAccessibleName(name);
  const truncated = within(button)
    .getAllByText(name)
    .filter((element) => element.closest(".truncate") !== null);
  expect(truncated.length).toBeGreaterThan(0);
  expect(within(button).getAllByTitle(name).length).toBeGreaterThan(0);
}

async function expectFullNameInOpenPanel(name: string, page: Page) {
  const { button } = renderRow(name, page);
  await userEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  const panelId = button.getAttribute("aria-controls");
  if (panelId === null) throw new Error("the row button names no panel");
  const panel = document.getElementById(panelId);
  if (panel === null) throw new Error("the row's panel is not in the document");
  const shown = within(panel)
    .queryAllByText(name)
    .filter((element) => element.closest(NOT_SHOWN_IN_FULL) === null);
  expect(shown.length).toBeGreaterThan(0);
  for (const element of shown) expect(element).toBeVisible();
}

afterEach(() => {
  cleanup();
});

const CASES = PAGES.flatMap((page) => [
  { page, label: "a 10-character name", name: SHORT_NAME },
  { page, label: "a 120-character name", name: LONG_NAME },
]);

describe("OptionCard A1 holds a long option name to one line in the row title", () => {
  it.each(CASES)(
    "A1, $page page: $label sits in a truncated title, with the full name in its title attribute and for screen readers",
    ({ name, page }) => {
      expectTitleHeldToOneLine(name, page);
    },
  );

  it.each(CASES)("A1, $page page: $label is shown in full in the open panel", async ({ name, page }) => {
    await expectFullNameInOpenPanel(name, page);
  });
});

const word = fc.stringMatching(/^[A-Za-z]{1,12}$/);
const optionName = fc.array(word, { minLength: 1, maxLength: 20 }).map((words) => words.join(" "));
const page = fc.constantFrom(...PAGES);

describe("OptionCard A1 property: every option name, short or long, on either page, gets the same one-line title", () => {
  it("A1: the title truncates and carries the full name for any name length", () => {
    fc.assert(
      fc.property(optionName, page, (name, onPage) => {
        try {
          expectTitleHeldToOneLine(name, onPage);
        } finally {
          cleanup();
        }
      }),
      { numRuns: 40, seed: 20261202 },
    );
  });

  it("A1: the open panel shows the full name for any name length", async () => {
    await fc.assert(
      fc.asyncProperty(optionName, page, async (name, onPage) => {
        try {
          await expectFullNameInOpenPanel(name, onPage);
        } finally {
          cleanup();
        }
      }),
      { numRuns: 20, seed: 20261202 },
    );
  });
});

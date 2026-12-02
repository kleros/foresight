import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { render, screen, within } from "@testing-library/react";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GATEWAY } from "@/testing/fixtures";

import type { SessionSummary } from "../../types";
import { sessionColumns } from "../../utils/__tests__/fixtures";
import { toSessionSummary, type SessionRow } from "../../utils/toSessionSummary";
import { SessionCard } from "../SessionCard";

/** 1 January 2100, so the resolution date is ahead whatever the wall clock reads. */
const FUTURE = "4102444800";
/** 2025-09-03, already past. */
const PAST = "1756900800";

const BADGES = ["Trading", "Closed", "Resolved"] as const;
type Badge = (typeof BADGES)[number];
const BADGE_TEXT = /^(Trading|Closed|Resolved)$/;

const WINNERS = ["Scaling with blobs", "Account abstraction today"];

const STYLES = path.join(__dirname, "..", "..", "..", "..", "styles");
/** Tailwind utilities that hide an element at rest; a `hover:` variant of one does not. */
const HIDING_CLASSES = new Set(["hidden", "invisible", "opacity-0", "sr-only"]);

let sheets: HTMLStyleElement[] = [];

/** The app's own stylesheets, so rules that hide an element until hover apply in jsdom. */
beforeAll(() => {
  const files = [
    path.join(STYLES, "global.css"),
    ...readdirSync(path.join(STYLES, "tokens")).map((file) => path.join(STYLES, "tokens", file)),
  ];
  sheets = files.map((file) => {
    const style = document.createElement("style");
    style.textContent = readFileSync(file, "utf8");
    document.head.append(style);
    return style;
  });
});
afterAll(() => sheets.forEach((style) => style.remove()));

function base(openingTime: string | null): SessionSummary {
  const row: SessionRow = {
    ...sessionColumns,
    title: "Devcon main stage",
    itemNamePlural: "Talks",
    outcomeCount: "4",
    keyword: "devcon main stage",
    openingTime,
  };
  return toSessionSummary(row, GATEWAY);
}

/** Spread, so fields `SessionSummary` may not declare yet reach the card without a cast. */
function withFields(session: SessionSummary, fields: object): SessionSummary {
  return { ...session, ...fields };
}

const fixtures: Record<Badge, () => SessionSummary> = {
  Trading: () => ({ ...base(FUTURE), resolved: false }),
  // the date has passed and the pools hold no liquidity, which is Closed by either reading of it
  Closed: () => withFields({ ...base(PAST), resolved: false }, { hasLiquidity: false }),
  Resolved: () => ({ ...base(PAST), resolved: true, winningOptionNames: WINNERS }),
};

function renderCard(session: SessionSummary) {
  const view = render(<SessionCard session={session} />);
  const link = screen.getByRole("link");
  return { ...view, link, card: within(link) };
}

/** The first element from `element` up to `card` that is hidden while nothing is hovered, if any. */
function hiddenAtRest(element: Element, card: Element): Element | null {
  for (let at: Element | null = element; at; at = at === card ? null : at.parentElement) {
    const style = getComputedStyle(at);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return at;
    if (style.opacity !== "" && Number(style.opacity) === 0) return at;
    if ([...at.classList].some((name) => HIDING_CLASSES.has(name))) return at;
  }
  return null;
}

/** The closest element holding both. */
function commonAncestor(a: Element, b: Element): Element {
  let at: Element | null = a;
  while (at && !at.contains(b)) at = at.parentElement;
  return at!;
}

describe("SessionCard A2 one badge for its state", () => {
  it.each(BADGES)("shows the %s badge, and no other state's badge", (state) => {
    const { card } = renderCard(fixtures[state]());

    const badges = card.getAllByText(BADGE_TEXT);
    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveTextContent(state);
  });

  it.each(BADGES)("shows the %s badge without hover", (state) => {
    const { card, link } = renderCard(fixtures[state]());

    expect(hiddenAtRest(card.getByText(state), link)).toBeNull();
  });

  it("shows exactly the badge of the state it is given, for any date that state allows", () => {
    const now = Math.floor(Date.now() / 1000);
    const DAY = 86_400;
    const session = fc.oneof(
      fc.integer({ min: now + DAY, max: Number(FUTURE) }).map((at) => ({
        state: "Trading" as const,
        session: { ...base(String(at)), resolved: false },
      })),
      fc.integer({ min: 1_700_000_000, max: now - DAY }).map((at) => ({
        state: "Closed" as const,
        session: withFields({ ...base(String(at)), resolved: false }, { hasLiquidity: false }),
      })),
      fc.integer({ min: 1_700_000_000, max: Number(FUTURE) }).map((at) => ({
        state: "Resolved" as const,
        session: { ...base(String(at)), resolved: true, winningOptionNames: WINNERS },
      })),
    );
    fc.assert(
      fc.property(session, ({ state, session }) => {
        const { card, link, unmount } = renderCard(session);
        try {
          const badges = card.getAllByText(BADGE_TEXT);
          expect(badges.map((badge) => badge.textContent?.trim())).toEqual([state]);
          expect(hiddenAtRest(badges[0]!, link)).toBeNull();
        } finally {
          unmount();
        }
      }),
      { numRuns: 15 },
    );
  });
});

describe("SessionCard A3 resolved winners", () => {
  it("keeps the Selected line with every winner's name on a resolved card", () => {
    const { card } = renderCard(fixtures.Resolved());

    const selected = card.getByText(/Selected:/);
    const line = selected.parentElement!;
    for (const name of WINNERS) expect(line).toHaveTextContent(name);
  });

  it("keeps the Selected line with a single winner's name", () => {
    const { card } = renderCard({ ...base(PAST), resolved: true, winningOptionNames: [WINNERS[1]!] });

    expect(card.getByText(/Selected:/).parentElement).toHaveTextContent(WINNERS[1]!);
  });
});

describe("SessionCard A4 resolution read failed", () => {
  it.each([
    ["ahead", FUTURE],
    ["past", PAST],
  ])("shows the unknown chip and no state badge when the date is %s", (_, openingTime) => {
    const { card } = renderCard({ ...base(openingTime), resolutionUnknown: true });

    expect(card.getByText("Status unknown")).toBeInTheDocument();
    expect(card.queryAllByText(BADGE_TEXT)).toHaveLength(0);
  });
});

describe("SessionCard A6 no resolution date on a resolved card", () => {
  it.each([
    ["past", "with winners", PAST, WINNERS],
    ["ahead", "with winners", FUTURE, WINNERS],
    ["past", "with no winner names read", PAST, undefined],
    ["past", "with an empty winner list", PAST, []],
    ["ahead", "with no winner names read", FUTURE, undefined],
  ])(
    "shows neither the resolution date nor the countdown when the date is %s, %s",
    (_, __, openingTime, winningOptionNames) => {
      const { card } = renderCard({ ...base(openingTime), resolved: true, winningOptionNames });

      expect(card.queryByText(/Resolution opens/)).toBeNull();
      expect(card.queryByText(/Countdown/)).toBeNull();
    },
  );

  it("still shows the resolution date on a card that has not resolved", () => {
    const { card } = renderCard({ ...base(PAST), resolved: false });

    expect(card.getByText(/Resolution opens/)).toBeInTheDocument();
  });
});

describe("SessionCard A7 green Resolved pill in the header", () => {
  it.each([
    ["with winners", WINNERS],
    ["with no winner names read", undefined],
  ])("puts the Resolved pill with the title, apart from the footer, %s", (_, winningOptionNames) => {
    const { card } = renderCard({ ...base(PAST), resolved: true, winningOptionNames });

    const pill = card.getByText("Resolved");
    const title = card.getByRole("heading", { name: "Devcon main stage" });
    const inBanner = pill.closest(".fs-session-card__banner") !== null;
    const header = commonAncestor(pill, title);
    expect(inBanner || !header.contains(card.getByText("View"))).toBe(true);
  });

  it("draws the Resolved pill in the success green", () => {
    const { card } = renderCard(fixtures.Resolved());

    const pill = card.getByText("Resolved");
    const own = [pill, pill.parentElement, pill.parentElement?.parentElement].filter((at) => at != null);
    const green = own.some((at) => /success|green/.test(`${at.getAttribute("style") ?? ""} ${at.className}`));
    expect(green).toBe(true);
  });
});

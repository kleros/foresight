import { render, screen, within } from "@testing-library/react";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { GATEWAY } from "@/testing/fixtures";

import type { SessionSummary } from "../../types";
import { sessionColumns } from "../../utils/__tests__/fixtures";
import { toSessionSummary, type SessionRow } from "../../utils/toSessionSummary";
import { SessionGrid } from "../SessionGrid";

/** 1 January 2100, so the resolution date is ahead whatever the wall clock reads. */
const FUTURE = "4102444800";
/** 2025-09-03, already past. */
const PAST = "1756900800";

function summary(id: string, title: string, openingTime: string, resolved: boolean): SessionSummary {
  const row: SessionRow = {
    ...sessionColumns,
    id,
    parentMarket: `0x${id.padStart(40, "0")}`,
    title,
    itemNamePlural: "Talks",
    outcomeCount: "3",
    keyword: title.toLowerCase(),
    openingTime,
  };
  return { ...toSessionSummary(row, GATEWAY), resolved };
}

/** Each card's session name, in document order. */
const cardNames = () =>
  screen.getAllByRole("link").map((link) => within(link).getByRole("heading", { name: /.+/ }).textContent);

/** Grid and list containers that hold at least one card, each with the number of cards it holds. */
function listsOfCards(container: HTMLElement) {
  const links = screen.getAllByRole("link");
  return [...container.querySelectorAll(".fs-session-grid, ul, ol, [role='list']")]
    .map((list) => links.filter((link) => list.contains(link)).length)
    .filter((count) => count > 0);
}

/** One list holds every card, and no list holds only some of them. */
function expectOneList(container: HTMLElement) {
  const counts = listsOfCards(container);
  expect(counts.length).toBeGreaterThan(0);
  expect(counts.every((count) => count === screen.getAllByRole("link").length)).toBe(true);
}

describe("SessionGrid A1 A8 one list", () => {
  it("lists resolved and open sessions in one list, in the order given, with no Resolved heading", () => {
    const sessions = [
      summary("1", "Resolved early talks", PAST, true),
      summary("2", "Open trading talks", FUTURE, false),
      summary("3", "Resolved late talks", FUTURE, true),
      summary("4", "Past date trading talks", PAST, false),
    ];
    const { container } = render(<SessionGrid sessions={sessions} />);

    expect(screen.queryByRole("heading", { name: "Resolved" })).toBeNull();
    expectOneList(container);
    expect(cardNames()).toEqual(sessions.map((session) => session.name));
  });

  it("keeps a resolved session above an open one when the query put it first", () => {
    const { container } = render(
      <SessionGrid sessions={[summary("1", "Done talks", PAST, true), summary("2", "Live talks", FUTURE, false)]} />,
    );

    expect(screen.queryByRole("heading", { name: "Resolved" })).toBeNull();
    expectOneList(container);
    expect(cardNames()).toEqual(["Done talks", "Live talks"]);
  });

  it("keeps every session it was given, each once", () => {
    const sessions = [
      summary("1", "Resolved early talks", PAST, true),
      summary("2", "Open trading talks", FUTURE, false),
      summary("3", "Resolved late talks", FUTURE, true),
    ];
    render(<SessionGrid sessions={sessions} />);

    for (const session of sessions) {
      expect(screen.getAllByRole("link", { name: new RegExp(session.name) })).toHaveLength(1);
    }
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });

  it("renders any mix of resolved and open sessions in the order given, with no Resolved heading", () => {
    const entry = fc.record({ resolved: fc.boolean(), past: fc.boolean() });
    fc.assert(
      fc.property(fc.array(entry, { minLength: 1, maxLength: 8 }), (entries) => {
        const sessions = entries.map(({ resolved, past }, index) =>
          summary(String(index + 1), `Session ${index + 1} talks`, past ? PAST : FUTURE, resolved),
        );
        const { container, unmount } = render(<SessionGrid sessions={sessions} />);
        try {
          expect(screen.queryByRole("heading", { name: "Resolved" })).toBeNull();
          expectOneList(container);
          expect(cardNames()).toEqual(sessions.map((session) => session.name));
        } finally {
          unmount();
        }
      }),
      { numRuns: 30 },
    );
  });
});

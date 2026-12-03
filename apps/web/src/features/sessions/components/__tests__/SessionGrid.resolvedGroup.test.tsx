import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GATEWAY } from "@/testing/fixtures";

import type { SessionSummary } from "../../types";
import { sessionColumns } from "../../utils/__tests__/fixtures";
import { toSessionSummary, type SessionRow } from "../../utils/toSessionSummary";
import { SessionGrid } from "../SessionGrid";

const FUTURE = "4102444800";

function summary(id: string, title: string, extra: Partial<SessionSummary> = {}, openingTime: string | null = FUTURE) {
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
  return { ...toSessionSummary(row, GATEWAY), ...extra };
}

const cardNames = () =>
  screen.getAllByRole("link").map((link) => within(link).getByRole("heading", { name: /.+/ }).textContent);

/** One grid or list holds every card, and none holds only some of them. */
function expectOneList(container: HTMLElement) {
  const links = screen.getAllByRole("link");
  const counts = [...container.querySelectorAll(".fs-session-grid, ul, ol, [role='list']")]
    .map((list) => links.filter((link) => list.contains(link)).length)
    .filter((count) => count > 0);
  expect(counts.length).toBeGreaterThan(0);
  expect(counts.every((count) => count === links.length)).toBe(true);
}

describe("SessionGrid A1 A8 no Resolved group", () => {
  it("lists every session with no Resolved heading when all of them resolved", () => {
    const { container } = render(
      <SessionGrid
        sessions={[summary("1", "First talks", { resolved: true }), summary("2", "Second talks", { resolved: true })]}
      />,
    );

    expect(screen.queryByRole("heading", { name: "Resolved" })).toBeNull();
    expectOneList(container);
    expect(cardNames()).toEqual(["First talks", "Second talks"]);
  });

  it("keeps a resolved session whose resolution date could not be read in its place in the list", () => {
    const { container } = render(
      <SessionGrid sessions={[summary("1", "Undated talks", { resolved: true }, null), summary("2", "Open talks")]} />,
    );

    expect(screen.queryByRole("heading", { name: "Resolved" })).toBeNull();
    expectOneList(container);
    expect(cardNames()).toEqual(["Undated talks", "Open talks"]);
  });

  it("shows no Resolved heading when no session resolved", () => {
    render(<SessionGrid sessions={[summary("1", "Open talks", { resolved: false }), summary("2", "Unread talks")]} />);

    expect(screen.queryByRole("heading", { name: "Resolved" })).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });

  it("says a session's status is unknown where its resolution could not be read, and only there", () => {
    const { container } = render(
      <SessionGrid
        sessions={[
          summary("1", "Unread talks", { resolutionUnknown: true }),
          summary("2", "Done talks", { resolved: true }),
        ]}
      />,
    );

    expect(within(screen.getByRole("link", { name: /Unread talks/ })).getByText("Status unknown")).toBeInTheDocument();
    expect(within(screen.getByRole("link", { name: /Done talks/ })).queryByText("Status unknown")).toBeNull();
    expectOneList(container);
    expect(cardNames()).toEqual(["Unread talks", "Done talks"]);
  });
});

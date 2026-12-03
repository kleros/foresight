import { cleanup, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GATEWAY } from "@/testing/fixtures";

import type { GroupCardMember, SessionSummary } from "../../types";
import { sessionColumns } from "../../utils/__tests__/fixtures";
import { toSessionSummary, type SessionRow } from "../../utils/toSessionSummary";
import { SessionCard } from "../SessionCard";

/** 2025-09-03, already past. */
const PAST = "1756900800";
/** 1 January 2100. */
const FUTURE = "4102444800";

function summary(openingTime: string | null, fields: Partial<SessionSummary> = {}): SessionSummary {
  const row: SessionRow = {
    ...sessionColumns,
    title: "Devcon main stage",
    itemNamePlural: "Talks",
    outcomeCount: "4",
    keyword: "devcon main stage",
    openingTime,
  };
  return { ...toSessionSummary(row, GATEWAY), ...fields };
}

function renderCard(session: SessionSummary) {
  render(<SessionCard session={session} />);
  return within(screen.getByRole("link"));
}

describe("SessionCard state badge edge cases", () => {
  it("says Invalid in place of the winners line on a card resolved Invalid", () => {
    const card = renderCard(summary(PAST, { resolved: true, invalid: true, winningOptionNames: [] }));

    expect(card.getByText("Invalid")).toBeInTheDocument();
    expect(card.getByText("Resolved")).toBeInTheDocument();
    expect(card.queryByText(/Selected:/)).toBeNull();
    expect(card.queryByText(/4 Talks/)).toBeNull();
  });

  it("badges a session whose resolution date was not read as Trading", () => {
    const card = renderCard(summary(null, { resolved: false }));

    expect(card.getByText("Trading")).toBeInTheDocument();
    expect(card.queryByText("Closed")).toBeNull();
  });

  it("badges by date and liquidity while the resolution read is pending", () => {
    const card = renderCard(summary(PAST, { hasLiquidity: false }));

    expect(card.getByText("Closed")).toBeInTheDocument();
  });

  it("badges a session past its date as Trading while a pool holds liquidity", () => {
    const card = renderCard(summary(PAST, { resolved: false, hasLiquidity: true }));

    expect(card.getByText("Trading")).toBeInTheDocument();
    expect(card.queryByText("Closed")).toBeNull();
  });

  it("shows the unknown chip on a session past its date whose liquidity read failed", () => {
    const card = renderCard(summary(PAST, { resolved: false }));

    expect(card.getByText("Status unknown")).toBeInTheDocument();
    expect(card.queryByText(/^(Trading|Closed|Resolved)$/)).toBeNull();
  });

  it("badges a session whose date is ahead as Trading while its liquidity is unread", () => {
    const card = renderCard(summary(FUTURE, { resolved: false }));

    expect(card.getByText("Trading")).toBeInTheDocument();
  });

  it("draws the badge as text with no icon", () => {
    const card = renderCard(summary(PAST, { resolved: true }));

    expect(card.getByText("Resolved").querySelector("svg, .fs-icon")).toBeNull();
  });

  it("badges a legacy session by the time its trading ends", () => {
    const ended = renderCard(summary(null, { tradingEndsAt: new Date(Number(PAST) * 1000) }));
    expect(ended.getByText("Closed")).toBeInTheDocument();
    cleanup();

    const open = renderCard(summary(null, { tradingEndsAt: new Date(Date.now() + 86_400_000) }));
    expect(open.getByText("Trading")).toBeInTheDocument();
  });

  it("gives a resolved card the same body as an open one", () => {
    const resolved = render(<SessionCard session={summary(PAST, { resolved: true })} />);
    const resolvedClass = resolved.container.querySelector(".fs-session-card__inner")!.className;
    resolved.unmount();

    const open = render(<SessionCard session={summary(PAST, { resolved: false })} />);
    expect(open.container.querySelector(".fs-session-card__inner")!.className).toBe(resolvedClass);
  });

  it("puts the badge in the banner's status slot", () => {
    const card = renderCard(summary(PAST, { resolved: true }));

    const slot = card.getByText("Resolved").closest(".fs-session-card__status");
    expect(slot?.parentElement).toHaveClass("fs-session-card__banner");
  });
});

describe("a group card's badge from its members", () => {
  const past = new Date(Number(PAST) * 1000);
  const ahead = new Date(Number(FUTURE) * 1000);
  const member = (id: string, fields: Partial<GroupCardMember>): GroupCardMember => ({ id, closesAt: past, ...fields });
  const group = (members: GroupCardMember[]) =>
    renderCard(summary(PAST, { id: "group:devcon", group: true, hasLiquidity: true, members }));

  it.each<[string, GroupCardMember[], string]>([
    [
      "Resolved once every member resolved",
      [member("13", { resolved: true }), member("14", { resolved: true })],
      "Resolved",
    ],
    [
      "Closed when one member resolved and the other's pools are empty past its date",
      [member("13", { resolved: true, hasLiquidity: true }), member("14", { resolved: false, hasLiquidity: false })],
      "Closed",
    ],
    [
      "Trading while one unresolved member's pools hold liquidity",
      [member("13", { resolved: true }), member("14", { resolved: false, hasLiquidity: true })],
      "Trading",
    ],
    [
      "Trading while one member's date is ahead, though another's read failed",
      [member("13", { closesAt: ahead }), member("14", { resolutionUnknown: true })],
      "Trading",
    ],
    [
      "unknown when one member resolved and the other's resolution read failed",
      [member("13", { resolved: true }), member("14", { resolutionUnknown: true })],
      "Status unknown",
    ],
    [
      "unknown when one member resolved and the other's liquidity read failed",
      [member("13", { resolved: true }), member("14", { resolved: false })],
      "Status unknown",
    ],
  ])("is %s", (_, members, badge) => {
    const card = group(members);

    expect(card.getAllByText(/^(Trading|Closed|Resolved|Status unknown)$/).map((at) => at.textContent)).toEqual([
      badge,
    ]);
  });
});

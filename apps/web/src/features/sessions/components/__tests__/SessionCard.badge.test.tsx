import { cleanup, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GATEWAY } from "@/testing/fixtures";

import type { SessionSummary } from "../../types";
import { sessionColumns } from "../../utils/__tests__/fixtures";
import { toSessionSummary, type SessionRow } from "../../utils/toSessionSummary";
import { SessionCard } from "../SessionCard";

/** 2025-09-03, already past. */
const PAST = "1756900800";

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

  it("shows no state badge while the resolution read is pending", () => {
    const card = renderCard(summary(PAST, { resolutionPending: true, hasLiquidity: false }));

    expect(card.queryByText(/^(Trading|Closed|Resolved)$/)).toBeNull();
  });

  it("badges a session past its date as Trading while a pool holds liquidity", () => {
    const card = renderCard(summary(PAST, { resolved: false, hasLiquidity: true }));

    expect(card.getByText("Trading")).toBeInTheDocument();
    expect(card.queryByText("Closed")).toBeNull();
  });

  it("badges a session past its date as Trading while its liquidity is unread", () => {
    const card = renderCard(summary(PAST, { resolved: false }));

    expect(card.getByText("Trading")).toBeInTheDocument();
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

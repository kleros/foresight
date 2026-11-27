import { describe, expect, it } from "vitest";

import { GATEWAY } from "@/testing/fixtures";

import { paths } from "@/config/paths";

import { type SessionRow, toListingCards } from "../toSessionSummary";
import { sessionColumns } from "./fixtures";

const GROUP = { id: "0xdeployer-devcon-8", title: "Devcon 8 events" };

function row(id: string, overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    ...sessionColumns,
    id,
    title: `Session ${id}`,
    itemNamePlural: "Events",
    outcomeCount: "3",
    keyword: `session ${id}`,
    ...overrides,
  };
}

const member = (id: string, outcomeCount: string, openingTime: string | null) =>
  row(id, { group: GROUP, outcomeCount, openingTime });

describe("toListingCards", () => {
  it("keeps an ungrouped session as its own card", () => {
    const cards = toListingCards([row("1"), row("2")], GATEWAY);

    expect(cards.map((card) => card.name)).toEqual(["Session 1", "Session 2"]);
    expect(cards.every((card) => card.memberIds === undefined)).toBe(true);
  });

  it("lists a group once, at its first listed member, though its members are apart", () => {
    const cards = toListingCards(
      [row("9"), member("13", "27", "1800000300"), row("8"), member("15", "24", "1800000100")],
      GATEWAY,
    );

    expect(cards.map((card) => card.name)).toEqual(["Session 9", "Devcon 8 events", "Session 8"]);
    expect(cards[1]).toMatchObject({
      id: `group:${GROUP.id}`,
      description: null,
      branchCount: 51,
      branchNoun: "Events",
      href: paths.group.getHref(GROUP.id),
      memberIds: ["13", "15"],
      closesAt: new Date(1800000100 * 1000),
    });
    expect(cards[1]!.keyword).toBe("devcon 8 events session 13 session 15");
  });

  it("gives a group no resolution date when no member has one", () => {
    const [card] = toListingCards([member("13", "27", null)], GATEWAY);

    expect(card!.closesAt).toBeNull();
  });
});

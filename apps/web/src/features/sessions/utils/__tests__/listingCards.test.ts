// @vitest-environment node
import { describe, expect, it } from "vitest";

import { paths } from "@/config/paths";

import { listingTotal, toListingCards, type ListedGroup } from "../listingCards";
import { sessionColumns } from "./fixtures";

const row = (id: string, outcomeCount: number, groupId: string | null, openingTime = "1790000000") => ({
  ...sessionColumns,
  id,
  parentMarket: `0x${id.padStart(40, "0")}`,
  itemNamePlural: "Events",
  outcomeCount: String(outcomeCount),
  keyword: `session ${id}`,
  openingTime,
  group_id: groupId,
});

const GROUP: ListedGroup = {
  id: "0xdeployer-devcon-8",
  title: "Devcon 8 events",
  sessions: [
    { id: "13", parentMarket: `0x${"13".padStart(40, "0")}`, outcomeCount: "27", openingTime: "1790000000" },
    { id: "14", parentMarket: `0x${"14".padStart(40, "0")}`, outcomeCount: "24", openingTime: "1790500000" },
    { id: "15", parentMarket: `0x${"15".padStart(40, "0")}`, outcomeCount: "24", openingTime: null },
  ],
};

describe("toListingCards", () => {
  it("gives a group one card at its first listed member, counting every member the indexer holds", () => {
    const cards = toListingCards([row("9", 4, null), row("14", 24, GROUP.id), row("13", 27, GROUP.id)], [GROUP], "");

    expect(cards.map((card) => card.id)).toEqual(["9", `group:${GROUP.id}`]);
    expect(cards[1]).toMatchObject({
      name: "Devcon 8 events",
      branchCount: 75,
      href: paths.group.getHref(GROUP.id),
      memberIds: ["13", "14", "15"],
      closesAt: new Date(1790500000 * 1000),
    });
  });

  it("gives each of two groups on one page its own card", () => {
    const other: ListedGroup = {
      id: "0xdeployer-devcon-9",
      title: "Devcon 9 events",
      sessions: [
        { id: "21", parentMarket: `0x${"21".padStart(40, "0")}`, outcomeCount: "5", openingTime: "1790000000" },
      ],
    };
    const cards = toListingCards(
      [row("13", 27, GROUP.id), row("21", 5, other.id), row("14", 24, GROUP.id)],
      [GROUP, other],
      "",
    );

    expect(cards.map((card) => [card.id, card.branchCount])).toEqual([
      [`group:${GROUP.id}`, 75],
      [`group:${other.id}`, 5],
    ]);
  });

  it("keeps a row on its own card where the listing read holds no group for it", () => {
    expect(toListingCards([row("14", 24, GROUP.id)], [], "").map((card) => [card.id, card.memberIds])).toEqual([
      ["14", undefined],
    ]);
  });
});

describe("listingTotal", () => {
  it("counts a group's listed members as one card", () => {
    const listed = [...GROUP.sessions.map((each) => each.parentMarket), `0x${"9".padStart(40, "0")}`];

    expect(listingTotal(listed, [GROUP])).toBe(2);
    expect(listingTotal(listed, [])).toBe(4);
  });

  it("counts only the members the listing holds", () => {
    expect(listingTotal([GROUP.sessions[0]!.parentMarket, `0x${"9".padStart(40, "0")}`], [GROUP])).toBe(2);
  });
});

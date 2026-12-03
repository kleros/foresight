// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { sessionColumns } from "./fixtures";
import { listingWindow, toGroupSummary, type GroupRow } from "../groupListing";
import { PER_PAGE } from "../listing";

const member = (id: string, outcomeCount: number, openingTime: string | null) => ({
  ...sessionColumns,
  id,
  parentMarket: `0x${id.padStart(40, "0")}`,
  title: `Day ${id}`,
  itemNamePlural: "Events",
  outcomeCount: String(outcomeCount),
  keyword: `day ${id}`,
  openingTime,
});

const group = (sessions: GroupRow["sessions"]): GroupRow => ({ id: "0xabc-devcon 9", title: "Devcon 9", sessions });

describe("toGroupSummary", () => {
  it("names the group, counts its members' events, and links to its page by its encoded id", () => {
    const card = toGroupSummary(group([member("13", 27, "100"), member("14", 24, "300")]), "https://gw")!;

    expect(card).toMatchObject({
      id: "group:0xabc-devcon 9",
      name: "Devcon 9",
      description: "2 questions in one market",
      branchCount: 51,
      href: "/group/0xabc-devcon%209",
      group: true,
    });
    expect(card.closesAt?.getTime()).toBe(300_000);
  });

  it("names an untitled group by its event count and noun, never by its key", () => {
    const card = toGroupSummary({ ...group([member("13", 27, "100"), member("14", 24, "300")]), title: "" }, "gw")!;

    expect(card.name).toBe("51 events");
    expect(card.name).not.toContain("devcon");
  });

  it("leaves the closing date unset where no member has one", () => {
    expect(toGroupSummary(group([member("13", 27, null)]), "https://gw")!.closesAt).toBeNull();
  });
});

describe("listingWindow pages the group cards first, then the ungrouped sessions", () => {
  it("fills page one after two groups with sessions, and starts page two where page one stopped", () => {
    expect(listingWindow(1, 2)).toEqual({ groupStart: 0, groupEnd: 2, sessionOffset: 0, sessionLimit: PER_PAGE - 2 });
    expect(listingWindow(2, 2)).toEqual({
      groupStart: 2,
      groupEnd: 2,
      sessionOffset: PER_PAGE - 2,
      sessionLimit: PER_PAGE,
    });
  });

  it("shows every card once across the pages, a page never holding more than PER_PAGE", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 40 }), (groups, sessions) => {
        const cards: string[] = [];
        for (let page = 1; page <= Math.ceil((groups + sessions) / PER_PAGE) + 1; page++) {
          const window = listingWindow(page, groups);
          const shown = [
            ...Array.from({ length: window.groupEnd - window.groupStart }, (_, i) => `g${window.groupStart + i}`),
            ...Array.from(
              { length: Math.max(0, Math.min(window.sessionLimit, sessions - window.sessionOffset)) },
              (_, i) => `s${window.sessionOffset + i}`,
            ),
          ];
          expect(shown.length).toBeLessThanOrEqual(PER_PAGE);
          cards.push(...shown);
        }
        expect(cards).toEqual([
          ...Array.from({ length: groups }, (_, i) => `g${i}`),
          ...Array.from({ length: sessions }, (_, i) => `s${i}`),
        ]);
      }),
    );
  });
});

import { cleanup, render, screen, within } from "@testing-library/react";
import fc from "fast-check";
import { getAddress } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { GroupHeader } from "../GroupHeader";
import type { GroupTotals } from "../memberFigures";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));

const SHARED = "Every Devcon event.";
const questionOf = (id: string) => `Which talks on stage ${id} rate highest?`;
const ownOf = (id: string) => `This session covers stage ${id}.`;
const TOTALS: GroupTotals = { symbol: "sDAI", market: { state: "unread" }, visitor: { state: "unread" } };

function member(id: string, question = questionOf(id), description: string | null = `${SHARED} ${ownOf(id)}`) {
  return {
    ...groupSession(id, 2),
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: getAddress("0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1"),
    description,
    iconUri: null,
    heroUri: null,
    question,
    itemName: "Event",
    itemNamePlural: "Events",
    metadataResolved: true,
    deployedChildCount: 2,
    setupComplete: true,
    collateralToken: null,
    collateralSymbol: "sDAI",
    invalidToken: null,
    blocks: [],
  } satisfies SessionDetail;
}

function renderHeader(members: SessionDetail[]) {
  render(
    <GroupHeader
      title="Devcon 8 events"
      status="trading"
      members={members}
      memberCount={members.length}
      totals={TOTALS}
    />,
  );
  return screen.getByRole("heading", { level: 1 }).closest("header")!;
}

const LONG_WORDS = [
  "across",
  "every",
  "talk",
  "given",
  "on",
  "the",
  "main",
  "stage",
  "during",
  "four",
  "days",
  "audience",
  "votes",
  "counted",
  "close",
];

/** The lists on the card holding a list item per question, with those items in order. */
function questionLists(card: HTMLElement, questions: readonly string[]) {
  return within(card)
    .queryAllByRole("list")
    .map((list) => ({
      list,
      items: within(list)
        .queryAllByRole("listitem")
        .filter((item) => item.parentElement === list),
    }))
    .filter(({ items }) => questions.every((question) => items.some((item) => item.textContent!.includes(question))));
}

/** The h2 headings on the card whose text holds the question, whatever else they hold. */
const h2sHolding = (card: HTMLElement, question: string) =>
  within(card)
    .queryAllByRole("heading", { level: 2 })
    .filter((heading) => heading.textContent!.includes(question));

const tokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

/** Class tokens in force at 375 px: responsive variants from sm (640 px) up do not apply there. */
const tokensAt375 = (element: Element) => tokens(element).filter((token) => !/^(sm|md|lg|xl|2xl):/.test(token));

/** Whether the element draws decimal list markers, by a Tailwind class or an inline style. */
const marksDecimal = (element: HTMLElement) =>
  tokensAt375(element).some((token) => /^list-(decimal|\[[^\]]*decimal[^\]]*\])$/.test(token)) ||
  /decimal/.test(`${element.style.listStyleType} ${element.style.listStyle}`);

const hidesMarker = (element: HTMLElement) =>
  tokensAt375(element).includes("list-none") ||
  /\bnone\b/.test(`${element.style.listStyleType} ${element.style.listStyle}`);

/** The number a reader sees on a list item: its leading digits, else its decimal list marker. */
function numberOf(item: HTMLElement) {
  const shown = /^\s*(\d+)/.exec(item.textContent ?? "");
  if (shown) return Number(shown[1]);
  const list = item.parentElement!;
  if (!(marksDecimal(item) || (marksDecimal(list) && !hidesMarker(item)))) return null;
  const value = item.getAttribute("value");
  if (value !== null) return Number(value);
  const siblings = [...list.children].filter((child) => child.tagName === "LI");
  return (list instanceof HTMLOListElement ? list.start : 1) + siblings.indexOf(item);
}

/** The innermost element in the item that holds the whole question. */
function questionElement(item: HTMLElement, question: string) {
  let found = item;
  for (;;) {
    const child = [...found.children].find((each) => each.textContent!.includes(question));
    if (!(child instanceof HTMLElement)) return found;
    found = child;
  }
}

const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const ruled = (value: string) => value !== "" && !/\bnone\b|\bhidden\b|^0(px)?\b/.test(value);

/** Whether a divider line sits between two adjacent question items: a rule element, a list divide, or an item border. */
function dividedBetween(
  card: HTMLElement,
  list: HTMLElement,
  [before, after]: readonly [HTMLElement, HTMLElement],
  [askedBefore, askedAfter]: readonly [string, string],
) {
  if (tokensAt375(list).some((token) => /^divide-y(-px|-[1-9]\d*)?$/.test(token))) return true;
  if (tokensAt375(after).some((token) => /^(not-first:)?border-[ty](-px|-[1-9]\d*)?$/.test(token))) return true;
  if (tokensAt375(before).some((token) => /^(not-last:)?border-[by](-px|-[1-9]\d*)?$/.test(token))) return true;
  if (ruled(after.style.borderTopWidth || after.style.borderTop)) return true;
  if (ruled(before.style.borderBottomWidth || before.style.borderBottom)) return true;
  const from = questionElement(before, askedBefore);
  const to = questionElement(after, askedAfter);
  return [...card.querySelectorAll('hr, [role="separator"]')].some((rule) => follows(from, rule) && follows(rule, to));
}

/** Layout that keeps a question on one line or wider than a 375 px screen, on the element or what holds it. */
function noWrapReasons(card: HTMLElement, element: HTMLElement) {
  const reasons: string[] = [];
  for (let node: HTMLElement | null = element; node && node !== card.parentElement; node = node.parentElement) {
    for (const token of tokensAt375(node)) {
      const fixed = /^(?:min-)?w-\[(\d+)px\]$/.exec(token) ?? /^(?:min-)?w-(\d+)$/.exec(token);
      const px = fixed ? Number(fixed[1]) * (token.includes("[") ? 1 : 4) : 0;
      if (
        /^(truncate|whitespace-nowrap|whitespace-pre|text-nowrap|line-clamp-1|w-max|min-w-max)$/.test(token) ||
        px > 375
      ) {
        reasons.push(token);
      }
    }
    if (/nowrap|^pre$/.test(node.style.whiteSpace)) reasons.push(`white-space: ${node.style.whiteSpace}`);
  }
  return reasons;
}

function expectLayoutA(card: HTMLElement, ids: readonly string[]) {
  const asked = ids.map(questionOf);
  const lists = questionLists(card, asked);
  expect(lists).toHaveLength(1);
  const { list, items } = lists[0]!;
  expect(items).toHaveLength(ids.length);
  expect(items.map(numberOf)).toEqual(ids.map((_, index) => index + 1));
  for (let index = 1; index < items.length; index++) {
    const pair = [items[index - 1]!, items[index]!] as const;
    expect(dividedBetween(card, list, pair, [asked[index - 1]!, asked[index]!])).toBe(true);
  }
  ids.forEach((id, index) => {
    expect(h2sHolding(card, asked[index]!)).toEqual([]);
    expect(within(card).getByText(ownOf(id))).toBeTruthy();
  });
}

afterEach(cleanup);

describe("group card questions layout acceptance", () => {
  it("A1 three questions render as three items of one list, with no h2 holding a question", () => {
    const card = renderHeader([member("13"), member("14"), member("15")]);
    const questions = [questionOf("13"), questionOf("14"), questionOf("15")];

    const lists = questionLists(card, questions);
    expect(lists).toHaveLength(1);
    expect(lists[0]!.items).toHaveLength(3);
    for (const question of questions) {
      expect(h2sHolding(card, question)).toEqual([]);
    }
  });

  it("A2 each question's own description stays reachable on the card", () => {
    const card = renderHeader([member("13"), member("14"), member("15")]);
    for (const id of ["13", "14", "15"]) {
      expect(within(card).getByText(ownOf(id))).toBeTruthy();
    }
  });

  it("A3 three questions give items a reader sees numbered 1, 2, 3", () => {
    const card = renderHeader([member("13"), member("14"), member("15")]);
    const [found] = questionLists(card, [questionOf("13"), questionOf("14"), questionOf("15")]);
    expect(found).toBeDefined();
    expect(found!.items.map(numberOf)).toEqual([1, 2, 3]);
  });

  it("A1 A3 a divider line separates each question item from the next", () => {
    const card = renderHeader([member("13"), member("14"), member("15")]);
    const questions = [questionOf("13"), questionOf("14"), questionOf("15")];
    const [found] = questionLists(card, questions);
    expect(found).toBeDefined();
    const { list, items } = found!;
    expect(dividedBetween(card, list, [items[0]!, items[1]!], [questions[0]!, questions[1]!])).toBe(true);
    expect(dividedBetween(card, list, [items[1]!, items[2]!], [questions[1]!, questions[2]!])).toBe(true);
  });

  it("A1 A2 A3 property: any count of distinct questions gives one numbered, divided list with each own description", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 6 }), fc.integer({ min: 10, max: 89 }), (count, first) => {
        cleanup();
        const ids = Array.from({ length: count }, (_, index) => String(first + index));
        const card = renderHeader(ids.map((id) => member(id)));
        expectLayoutA(card, ids);
      }),
      { numRuns: 15, seed: 20261202 },
    );
  });

  it("Implicit property: a long question keeps its whole text and nothing holds it to one line or past 375 px", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 4 }),
        fc.array(fc.constantFrom(...LONG_WORDS), { minLength: 20, maxLength: 40 }),
        (count, words) => {
          cleanup();
          const ids = Array.from({ length: count }, (_, index) => String(20 + index));
          const asked = ids.map((id) => `Which talk on stage ${id} rates highest ${words.join(" ")}?`);
          const card = renderHeader(ids.map((id, index) => member(id, asked[index])));
          asked.forEach((question) => {
            const item = within(card)
              .getAllByRole("listitem")
              .find((each) => each.textContent!.includes(question));
            expect(item).toBeDefined();
            expect(noWrapReasons(card, questionElement(item!, question))).toEqual([]);
          });
        },
      ),
      { numRuns: 15, seed: 20261203 },
    );
  });
});

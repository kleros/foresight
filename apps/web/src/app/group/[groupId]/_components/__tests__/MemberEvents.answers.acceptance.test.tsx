import type { ReactNode } from "react";

import { cleanup, render, screen, within } from "@testing-library/react";
import fc from "fast-check";
import { getAddress } from "viem";
import { gnosis } from "viem/chains";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import type { SessionChartData, SessionDetail, SessionStats } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";
import { shortenName } from "@/features/sessions/utils/chartDisplay";

import { StatusChip } from "@/components/ui/StatusChip";

import { sessionResults } from "@/utils/sessionResults";

import type { ChildResolution, ParentResolution, SessionResolution } from "@/types/sessionResolution";

import { GroupPage } from "../GroupPage";

interface Member {
  detail: SessionDetail;
  stats: SessionStats;
  parent: ParentResolution;
  children: SessionResolution["children"];
  chart: SessionChartData;
  /** Whether any pool holds liquidity; false with a past close reads as closed. */
  liquid: boolean | undefined;
}

const fake = vi.hoisted(() => {
  const state: { group: SessionGroup | undefined; members: Member[] } = { group: undefined, members: [] };
  return {
    state,
    owner: "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1",
    ok: <T,>(data: T | undefined) => ({ data, isError: false, isPending: data === undefined }),
    byMarket: (parentMarket: string | undefined) =>
      state.members.find((each) => each.detail.parentMarket.toLowerCase() === parentMarket?.toLowerCase()),
    byId: (id: unknown) => state.members.find((each) => each.detail.id === String(id)),
  };
});

vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: gnosis,
}));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: fake.owner }) }));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => "0xfac7000000000000000000000000000000000001",
  tradeExecutorFactoryAddress: () => "0xfac7000000000000000000000000000000000002",
}));
vi.mock("@/features/sessions/api/getSessionGroup", () => ({ useSessionGroup: () => fake.ok(fake.state.group) }));
vi.mock("@/features/sessions/api/getSession", () => ({
  useSession: (parentMarket: string | undefined) => fake.ok(fake.byMarket(parentMarket)?.detail),
}));
vi.mock("@/features/sessions/api/getSessionStats", () => ({
  useSessionStats: (id: string | undefined) => fake.ok(fake.byId(id)?.stats),
}));
vi.mock("@/features/sessions/api/getSessionChart", () => ({
  useSessionChart: (session: { id: string } | undefined) => fake.ok(fake.byId(session?.id)?.chart),
}));
vi.mock("@/features/sessions/api/getSessionLedger", () => ({ useSessionLedger: () => fake.ok(undefined) }));
vi.mock("@/features/liquidity/api/getParentPrices", () => ({ useParentPrices: () => fake.ok(undefined) }));
vi.mock("@/features/liquidity/api/getLiquidityPools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/liquidity/api/getLiquidityPools")>()),
  useLiquidityPools: (markets: { parentMarket: string } | undefined) => {
    const liquid = fake.byMarket(markets?.parentMarket)?.liquid;
    if (liquid === undefined) return fake.ok(undefined);
    const status = liquid ? "live" : "none";
    return fake.ok({ session: undefined, branches: [{ up: { status }, down: { status } }] });
  },
}));
vi.mock("@/features/resolution/api/useSessionResolution", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/resolution/api/useSessionResolution")>()),
  useSessionResolution: (read: { sessionId: unknown } | undefined) => ({
    parent: read ? fake.byId(read.sessionId)?.parent : undefined,
    children: read ? fake.byId(read.sessionId)?.children : undefined,
    recheckParent: undefined,
  }),
}));
vi.mock("../useSettlement", () => ({ useSettlement: () => fake.ok(undefined) }));
vi.mock("../GroupTradeHistory", () => ({ GroupTradeHistory: () => null }));
vi.mock("../useGroupRedeem", () => ({ useGroupRedeem: () => ({ owner: undefined, isWrongChain: false }) }));
vi.mock("@/features/sessions/api/getIndexerLag", () => ({ useIndexerBehind: () => false }));
vi.mock("@/features/predict/run/ownership", () => ({
  tabOwnership: () => ({
    heldElsewhere: () => Promise.resolve(false),
    heldHere: () => false,
    claim: () => Promise.resolve(() => {}),
  }),
}));
vi.mock("@/components/wallet/EnsureChain", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/app/market/[parentMarket]/_components/useOptionPositions", () => ({ useOptionPositions: () => ({}) }));
vi.mock("@/features/sessions/components/SessionChart", () => ({ SessionChart: () => <div data-testid="chart" /> }));

const DAY = 86_400_000;
const NOW = Date.now();
const UNRESOLVED: ParentResolution = { resolved: false };
const questionOf = (id: string) => `Which talks on stage ${id} rate highest?`;

/** A colour no other option of the group has, so the group keeps every option's own colour. */
const ownColor = (id: string, index: number) =>
  `#${(0x1f2f3f + Number(id) * 0x0b0000 + index * 0x000b0b).toString(16).padStart(6, "0")}`;

type Phase = "trading" | "closed";

function member(
  id: string,
  outcomeCount: number,
  {
    colors = [],
    names = [],
    phase = "trading",
  }: { colors?: readonly string[]; names?: readonly string[]; phase?: Phase } = {},
): Member {
  const base = groupSession(id, outcomeCount, {
    openedAt: new Date(NOW - 6 * DAY),
    closesAt: phase === "closed" ? new Date(NOW - DAY) : new Date(NOW + 3 * DAY),
  });
  const detail = {
    ...base,
    options: base.options.map((option, index) => ({
      ...option,
      name: names[index] ?? option.name,
      color: colors[index] ?? ownColor(id, index),
      market: getAddress(option.market),
    })),
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: getAddress(fake.owner),
    description: `Every Devcon event. This session covers stage ${id}.`,
    iconUri: null,
    heroUri: null,
    question: questionOf(id),
    itemName: "Event",
    itemNamePlural: "Events",
    metadataResolved: true,
    deployedChildCount: outcomeCount,
    setupComplete: true,
    collateralToken: null,
    collateralSymbol: "sDAI",
    invalidToken: null,
    blocks: [],
  } satisfies SessionDetail;
  return {
    detail,
    stats: { traders: 0, volumeUnderlying: 0n, volumeOutcome: 0n, pools: [] },
    parent: UNRESOLVED,
    children: {},
    chart: [],
    liquid: phase === "closed" ? false : undefined,
  };
}

/** A parent that resolved to `winners`, out of `outcomeCount` options. */
function resolvedTo(outcomeCount: number, winners: readonly number[]): ParentResolution {
  return {
    resolved: true,
    invalid: false,
    winningOutcomes: [...winners],
    payoutNumerators: [...Array.from({ length: outcomeCount }, (_, index) => (winners.includes(index) ? 1n : 0n)), 0n],
    payoutDenominator: BigInt(winners.length),
  };
}

const invalidParent = (outcomeCount: number): ParentResolution => ({
  resolved: true,
  invalid: true,
  winningOutcomes: [],
  payoutNumerators: [...Array.from({ length: outcomeCount }, () => 0n), 1n],
  payoutDenominator: 1n,
});

/** A child market that resolved at `value` on its 0 to 100 scale. */
const childAt = (detail: SessionDetail, outcomeIndex: number, value: number): ChildResolution => ({
  deployed: true,
  market: detail.options[outcomeIndex]!.market,
  resolved: true,
  invalid: false,
  finalValue: value,
  payoutNumerators: [BigInt(100 - value), BigInt(value), 0n],
  payoutDenominator: 100n,
});

/** Resolves `id` with each winner's child at its value. */
function resolvedMember(
  id: string,
  outcomeCount: number,
  answers: Readonly<Record<number, number>>,
  shape: { colors?: readonly string[]; names?: readonly string[] } = {},
): Member {
  const winners = Object.keys(answers).map(Number);
  const base = member(id, outcomeCount, shape);
  const children = Object.fromEntries(
    winners.map((winner) => [winner, childAt(base.detail, winner, answers[winner]!)]),
  );
  return { ...base, parent: resolvedTo(outcomeCount, winners), children };
}

const invalidMember = (id: string, outcomeCount: number): Member => ({
  ...member(id, outcomeCount),
  parent: invalidParent(outcomeCount),
});

/** Each winner of `each` with its final value as sessionResults states it. */
function expectedAnswers(each: Member) {
  const results = sessionResults(each.parent, each.children, each.detail.options);
  return (results?.winners ?? []).map((option) => {
    const result = results!.options[option.market.toLowerCase()];
    return { option, text: result?.kind === "final" ? result.text : "" };
  });
}

function showGroup(members: Member[]) {
  fake.state.group = {
    id: "0xdeployer-devcon-8",
    title: "Devcon 8 events",
    members: members.map((each) => ({ id: each.detail.id, parentMarket: each.detail.parentMarket })),
  };
  fake.state.members = members;
  render(<GroupPage groupId="0xdeployer-devcon-8" />);
}

afterEach(cleanup);

/** The smallest ancestor of `heading` that holds the question's option rows. */
function blockOf(heading: HTMLElement, detail: SessionDetail) {
  let block: HTMLElement = heading;
  while (block.parentElement && rowListsOf(block, detail).length === 0) block = block.parentElement;
  return block;
}

/** The question's heading in the group rows: its block holds its option rows and no other question. */
function headingOf(each: Member) {
  const others = fake.state.members.filter((other) => other !== each).map((other) => other.detail.question);
  const headings = screen.getAllByRole("heading", { name: each.detail.question }).filter((heading) => {
    const block = blockOf(heading, each.detail);
    return (
      rowListsOf(block, each.detail).length > 0 &&
      !others.some((question) => (block.textContent ?? "").includes(question))
    );
  });
  expect(headings.length, `a row heading for ${each.detail.question}`).toBe(1);
  return headings[0]!;
}

/** The lists whose items are the question's option rows: one item per option, each naming its own option, no chip. */
function rowListsOf(block: HTMLElement, detail: SessionDetail) {
  return within(block)
    .queryAllByRole("list")
    .filter((list) => {
      const items = [...list.children].filter((child) => child.tagName === "LI");
      return (
        items.length === detail.options.length &&
        detail.options.every((option) => items.some((item) => (item.textContent ?? "").includes(option.name))) &&
        !items.some((item) => hasAnyChip(item, optionNames({ detail })))
      );
    });
}

const liveBlocks = new WeakMap<HTMLElement, HTMLElement>();

/**
 * What sits under the question's heading ahead of its option rows: a copy of the heading's block with
 * each row list swapped for an empty template, so every other element keeps its place in the page.
 */
function underHeading(each: Member) {
  const block = blockOf(headingOf(each), each.detail);
  expect(rowListsOf(block, each.detail).length, `${each.detail.question} has its option rows`).toBeGreaterThan(0);
  const copy = block.cloneNode(true);
  if (!(copy instanceof HTMLElement)) throw new Error("block is not an element");
  for (const list of rowListsOf(copy, each.detail)) list.replaceWith(document.createElement("template"));
  for (const other of fake.state.members) {
    if (other === each) continue;
    for (const option of other.detail.options) {
      expect(copy.textContent, `${each.detail.question} block holds only its own question`).not.toMatch(
        named(option.name),
      );
    }
  }
  liveBlocks.set(copy, block);
  return copy;
}

/** The page element that `node`, inside the copy `scope` from underHeading, was copied from. */
function liveOf(node: HTMLElement, scope: HTMLElement): HTMLElement {
  const path: number[] = [];
  for (let current = node; current !== scope;) {
    const parent = current.parentElement;
    if (!parent) throw new Error("node is not inside the copy");
    path.unshift([...parent.children].indexOf(current));
    current = parent;
  }
  let live: HTMLElement | undefined = liveBlocks.get(scope);
  if (!live) throw new Error("scope is not a copy from underHeading");
  for (const index of path) {
    const child: Element | undefined = live.children[index];
    if (!(child instanceof HTMLElement)) throw new Error("the page has no element at the copied place");
    live = child;
  }
  return live;
}

/** Tailwind classes that hide an element, each with the responsive classes that show it again. */
const HIDING: ReadonlyArray<readonly [string, RegExp]> = [
  ["hidden", /^[\w-]+:(block|flex|inline|inline-block|inline-flex|grid|inline-grid|contents|table|flow-root)$/],
  ["invisible", /^[\w-]+:visible$/],
  ["sr-only", /^[\w-]+:not-sr-only$/],
];

/** Whether `element` shows on the page: no hiding attribute, style or class on it or an ancestor. */
function isShown(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden) return false;
    const style = getComputedStyle(node);
    if (style.display === "none" || ["hidden", "collapse"].includes(style.visibility) || style.opacity === "0") {
      return false;
    }
    const classes = [...node.classList];
    if (HIDING.some(([hiding, showing]) => classes.includes(hiding) && !classes.some((name) => showing.test(name)))) {
      return false;
    }
  }
  return true;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const named = (name: string) => new RegExp(`${escape(name)}(?!\\d)`);
const chipPattern = (name: string, answer: string) =>
  new RegExp(`(^|[^\\w.])${escape(name)}\\s*\\|\\s*${escape(answer)}($|[^\\w.])`);

/** The innermost element whose text reads "name | answer". */
function chipIn(scope: HTMLElement, name: string, answer: string) {
  const pattern = chipPattern(name, answer);
  const matches = [scope, ...scope.querySelectorAll<HTMLElement>("*")].filter((element) =>
    pattern.test(element.textContent ?? ""),
  );
  return matches.find((element) => ![...element.children].some((child) => matches.some((match) => match === child)));
}

/** Whether any text under `scope` reads like a chip of one of `names`: the name, then "|". */
const hasAnyChip = (scope: Element, names: readonly string[]) =>
  names.some((name) => new RegExp(`${escape(name)}(?!\\d)\\s*\\|`).test(scope.textContent ?? ""));

/** The element that holds `text` in one of its own text nodes. */
function holderOf(chip: HTMLElement, text: string) {
  return (
    [chip, ...chip.querySelectorAll<HTMLElement>("*")].find((element) =>
      [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.includes(text)),
    ) ?? chip
  );
}

/** `#rrggbb` for an opaque hex, rgb() or black/white colour; null for anything else. */
function hexOf(value: string): string | null {
  const color = value.trim().toLowerCase();
  if (color === "white") return "#ffffff";
  if (color === "black") return "#000000";
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(color);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*1(?:\.0+)?)?\)$/.exec(color);
  if (!rgb) return null;
  return `#${rgb
    .slice(1, 4)
    .map((part) => Number(part).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** A declared value with any var() read from the custom properties set on it or its ancestors. */
function resolved(value: string, from: HTMLElement): string {
  const reference = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(value.trim());
  if (!reference) return value;
  for (let node: HTMLElement | null = from; node; node = node.parentElement) {
    const found = node.style.getPropertyValue(reference[1]!).trim();
    if (found) return resolved(found, node);
  }
  return reference[2] ? resolved(reference[2], from) : value;
}

/** The value the document's stylesheets give `property` on `element`: the last rule that matches it. */
function sheetValue(element: HTMLElement, property: string) {
  let value = "";
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule)) continue;
      let matches = false;
      try {
        matches = element.matches(rule.selectorText);
      } catch {
        matches = false;
      }
      if (matches && rule.style.getPropertyValue(property)) value = rule.style.getPropertyValue(property);
    }
  }
  return value;
}

/**
 * The colour an element sets for `kind` itself: its inline style, then a stylesheet rule in the document
 * (custom properties resolved), then a Tailwind colour class, which jsdom has no stylesheet for.
 */
function declaredColor(element: HTMLElement, kind: "text" | "background"): string | null {
  const properties = kind === "text" ? ["color"] : ["background-color", "background"];
  for (const read of [
    (property: string) => element.style.getPropertyValue(property),
    (property: string) => sheetValue(element, property),
  ]) {
    for (const property of properties) {
      const raw = read(property);
      if (!raw) continue;
      const color = hexOf(resolved(raw, element));
      if (color) return color;
    }
  }
  const prefix = kind === "text" ? "text" : "bg";
  for (const name of element.classList) {
    const match = new RegExp(`^${prefix}-(?:\\[(#[0-9a-fA-F]{3,6})\\]|(white|black))$`).exec(name);
    if (match) return hexOf(match[1] ?? match[2]!);
  }
  return null;
}

/** The nearest colour of `kind` set from `element` up to `limit`, on the page. */
function effectiveColor(element: HTMLElement, limit: HTMLElement, kind: "text" | "background") {
  for (let node: HTMLElement | null = element; node && node !== limit.parentElement; node = node.parentElement) {
    const color = declaredColor(node, kind);
    if (color) return color;
  }
  return null;
}

/** Black on a colour whose BT.601 luma is above 0.6, white on any other. */
function lumaText(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#000000" : "#ffffff";
}

/** Asserts a chip reads "name | answer" under the heading, shown, on the option's colour, in readable text. */
function expectChip(scope: HTMLElement, name: string, answer: string, color: string) {
  const chip = chipIn(scope, name, answer);
  expect(chip, `${name} | ${answer}`).toBeDefined();
  const live = liveOf(chip!, scope);
  const block = liveOf(scope, scope);
  for (const text of [name, answer]) {
    const holder = holderOf(live, text);
    expect(isShown(holder), `${text} of ${name} | ${answer} shows`).toBe(true);
    const background = effectiveColor(holder, block, "background");
    const foreground = effectiveColor(holder, block, "text");
    expect(background, `${text} sits on ${name}'s colour`).toBe(color);
    expect(foreground, `${text} has a text colour`).not.toBeNull();
    expect(foreground, `${text} is white, or black on a light colour`).toBe(lumaText(background!));
  }
  return chip!;
}

/** The inline colours StatusChip gives its Invalid pill: the pill's look. */
function invalidLook() {
  const { container, unmount } = render(<StatusChip tone="attention" label="Invalid" />);
  const pill = container.firstElementChild;
  if (!(pill instanceof HTMLElement)) throw new Error("StatusChip renders no element");
  const look = { color: pill.style.color, background: pill.style.background || pill.style.backgroundColor };
  unmount();
  expect(look.color).not.toBe("");
  expect(look.background).not.toBe("");
  return look;
}

/** The elements under `scope` that read "Invalid" and wear the Invalid pill's colours. */
function invalidPillsIn(scope: HTMLElement) {
  const look = invalidLook();
  const wears = (element: HTMLElement) =>
    element.style.color === look.color &&
    (element.style.background || element.style.backgroundColor) === look.background;
  return [scope, ...scope.querySelectorAll<HTMLElement>("*")].filter(
    (element) =>
      (element.textContent ?? "").trim() === "Invalid" &&
      (wears(element) || [...element.querySelectorAll<HTMLElement>("*")].some(wears)),
  );
}

function expectInvalidPill(scope: HTMLElement, label: string) {
  const pills = invalidPillsIn(scope);
  expect(pills.length, `${label} has the Invalid pill`).toBeGreaterThan(0);
  expect(
    pills.some((pill) => isShown(liveOf(pill, scope))),
    `${label}: the Invalid pill shows`,
  ).toBe(true);
}

const optionNames = (each: Pick<Member, "detail">) => each.detail.options.map((option) => option.name);

/** Whether a Tailwind class or inline style on `element` clips its text to one line with an ellipsis. */
function clipsWithEllipsis(element: HTMLElement) {
  const classes = element.classList;
  if (classes.contains("truncate")) return true;
  const style = getComputedStyle(element);
  const overflow =
    classes.contains("overflow-hidden") ||
    classes.contains("overflow-clip") ||
    classes.contains("overflow-x-hidden") ||
    ["hidden", "clip"].includes(style.overflow) ||
    ["hidden", "clip"].includes(style.overflowX);
  const ellipsis = classes.contains("text-ellipsis") || style.textOverflow === "ellipsis";
  return overflow && ellipsis;
}

const UNBOUNDED = new Set(["", "none", "auto", "max-content", "fit-content", "min-content"]);

/** Whether `element` sets a width or a maximum width, by Tailwind class or style. */
function boundsWidth(element: HTMLElement) {
  if (
    [...element.classList].some((name) => /^(max-w|w)-/.test(name) && !/^(max-w|w)-(none|max|fit|auto|min)$/.test(name))
  ) {
    return true;
  }
  const style = getComputedStyle(element);
  return !UNBOUNDED.has(style.maxWidth) || !UNBOUNDED.has(style.width);
}

describe("group rows: each question's answers under its heading", () => {
  it('A1 Event 1.2 resolved 7 shows "Event 1.2 | 7" under its heading, on its colour, readable', () => {
    const first = resolvedMember("1", 6, { 2: 7, 5: 4 });
    const second = member("2", 3);
    showGroup([first, second]);

    const under = underHeading(first);
    const event = first.detail.options[2]!;
    expect(event.name).toBe("Event 1.2");
    expectChip(under, "Event 1.2", "7", event.color);
  });

  it("A1 each winner of a resolved question shows as its own chip under that question's heading", () => {
    const first = resolvedMember(
      "1",
      6,
      { 2: 7, 5: 4 },
      {
        colors: ["#336699", "#22aa55", "#e8c547", "#aa3344", "#7744aa", "#1b2a6b"],
      },
    );
    const second = member("2", 3);
    showGroup([first, second]);

    const under = underHeading(first);
    const answers = expectedAnswers(first);
    expect(answers.map(({ option }) => option.name)).toEqual(["Event 1.2", "Event 1.5"]);
    for (const { option, text } of answers) expectChip(under, option.name, text, option.color);
  });

  it("A1 the chips sit under the heading: after it, in its block", () => {
    const first = resolvedMember("1", 4, { 1: 30 });
    showGroup([first, member("2", 2)]);

    const heading = headingOf(first);
    const block = blockOf(heading, first.detail);
    const rows = rowListsOf(block, first.detail);
    const [answer] = expectedAnswers(first);
    const name = answer!.option.name;
    const shown = [...block.querySelectorAll<HTMLElement>("*")].filter(
      (element) =>
        chipPattern(name, answer!.text).test(element.textContent ?? "") &&
        !element.contains(heading) &&
        !rows.some((list) => list.contains(element)),
    );
    expect(shown.length, `${name} | ${answer!.text} under its heading`).toBeGreaterThan(0);
    for (const element of shown) {
      expect(heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("A1 property: every winner of every resolved question shows name | answer on its colour, readable", () => {
    const hex = fc
      .array(fc.integer({ min: 0, max: 255 }), { minLength: 3, maxLength: 3 })
      .map((parts) => `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`);
    const resolvedArb = fc.record({
      outcomes: fc.integer({ min: 1, max: 4 }),
      winnerMask: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
      values: fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 4, maxLength: 4 }),
      colors: fc.uniqueArray(hex, { minLength: 4, maxLength: 4 }),
    });
    fc.assert(
      fc.property(fc.array(resolvedArb, { minLength: 1, maxLength: 2 }), (specs) => {
        cleanup();
        const members = specs.map((spec, index) => {
          const winners = Array.from({ length: spec.outcomes }, (_, outcome) => outcome).filter(
            (outcome) => outcome === 0 || spec.winnerMask[outcome],
          );
          return resolvedMember(
            String(index + 1),
            spec.outcomes,
            Object.fromEntries(winners.map((winner) => [winner, spec.values[winner]!])),
            { colors: spec.colors.map((color, slot) => (index === 0 ? color : ownColor(String(index + 1), slot))) },
          );
        });
        showGroup([...members, member(String(members.length + 1), 2)]);
        for (const each of members) {
          const under = underHeading(each);
          for (const { option, text } of expectedAnswers(each)) expectChip(under, option.name, text, option.color);
        }
      }),
      { numRuns: 12, seed: 20261206 },
    );
  });

  it("A2 a trading question shows no chips, beside a resolved one that does", () => {
    const resolvedOne = resolvedMember("1", 3, { 0: 55 });
    const trading = member("2", 3);
    showGroup([resolvedOne, trading]);

    expect(hasAnyChip(underHeading(trading), optionNames(trading))).toBe(false);
    const [answer] = expectedAnswers(resolvedOne);
    expect(chipIn(underHeading(resolvedOne), answer!.option.name, answer!.text)).toBeDefined();
  });

  it("A2 a closed question shows no chips, beside a resolved one that does", () => {
    const resolvedOne = resolvedMember("1", 3, { 1: 20 });
    const closed = member("2", 3, { phase: "closed" });
    showGroup([resolvedOne, closed]);

    expect(hasAnyChip(underHeading(closed), optionNames(closed))).toBe(false);
    const [answer] = expectedAnswers(resolvedOne);
    expect(chipIn(underHeading(resolvedOne), answer!.option.name, answer!.text)).toBeDefined();
  });

  it("A2 property: only resolved questions show chips; trading and closed ones show none", () => {
    const phaseArb = fc.constantFrom<"trading" | "closed" | "resolved">("trading", "closed", "resolved");
    fc.assert(
      fc.property(
        fc.array(fc.record({ phase: phaseArb, outcomes: fc.integer({ min: 1, max: 4 }) }), {
          minLength: 2,
          maxLength: 3,
        }),
        (specs) => {
          cleanup();
          const members = specs.map(({ phase, outcomes }, index) => {
            const id = String(index + 1);
            return phase === "resolved"
              ? resolvedMember(id, outcomes, { 0: 10 * (index + 1) })
              : member(id, outcomes, { phase });
          });
          showGroup(members);
          members.forEach((each, index) => {
            const under = underHeading(each);
            if (specs[index]!.phase === "resolved") {
              const [answer] = expectedAnswers(each);
              expect(chipIn(under, answer!.option.name, answer!.text)).toBeDefined();
            } else {
              expect(hasAnyChip(under, optionNames(each)), `${specs[index]!.phase} shows no chips`).toBe(false);
            }
          });
        },
      ),
      { numRuns: 12, seed: 20261207 },
    );
  });

  it("A3 an Invalid question shows the Invalid pill under its heading, and no chips", () => {
    const invalid = invalidMember("1", 3);
    const resolvedOne = resolvedMember("2", 3, { 2: 40 });
    showGroup([invalid, resolvedOne]);

    const under = underHeading(invalid);
    expectInvalidPill(under, invalid.detail.question);
    expect(hasAnyChip(under, optionNames(invalid))).toBe(false);

    const other = underHeading(resolvedOne);
    expect(invalidPillsIn(other)).toEqual([]);
    const [answer] = expectedAnswers(resolvedOne);
    expect(chipIn(other, answer!.option.name, answer!.text)).toBeDefined();
  });

  it("A3 every Invalid question of a group shows its own Invalid pill", () => {
    const members = [invalidMember("1", 2), invalidMember("2", 4)];
    showGroup(members);

    for (const each of members) {
      const under = underHeading(each);
      expectInvalidPill(under, each.detail.question);
      expect(hasAnyChip(under, optionNames(each))).toBe(false);
    }
  });

  it("A3 a trading question beside an Invalid one shows no Invalid pill", () => {
    const invalid = invalidMember("1", 3);
    const trading = member("2", 3);
    showGroup([invalid, trading]);

    expectInvalidPill(underHeading(invalid), invalid.detail.question);
    expect(invalidPillsIn(underHeading(trading))).toEqual([]);
  });

  it("Implicit a long name is shortened as the legend does, its full name in the title", () => {
    const long = "Opening keynote: the future of Ethereum research";
    const first = resolvedMember("1", 3, { 1: 12 }, { names: ["Event 1.0", long, "Event 1.2"] });
    showGroup([first, member("2", 2)]);

    const under = underHeading(first);
    const [answer] = expectedAnswers(first);
    expect(answer!.option.name).toBe(long);
    const chip = chipIn(under, long, answer!.text) ?? chipIn(under, shortenName(long), answer!.text);
    expect(chip, `a chip for ${long}`).toBeDefined();
    const live = liveOf(chip!, under);
    const block = liveOf(under, under);
    const titled = [live, ...live.querySelectorAll<HTMLElement>("*")];
    for (let node = live.parentElement; node && node !== block; node = node.parentElement) titled.push(node);
    expect(titled.some((element) => (element.getAttribute("title") ?? "").includes(long))).toBe(true);

    const whole = live.textContent!.includes(long);
    const holder = holderOf(live, whole ? long : shortenName(long));
    expect(isShown(holder), `${long} shows`).toBe(true);
    const bounded: HTMLElement[] = [];
    for (let node: HTMLElement | null = holder; node && node !== block; node = node.parentElement) bounded.push(node);
    expect(!whole || clipsWithEllipsis(holder), `${long} is clipped with an ellipsis`).toBe(true);
    expect(!whole || bounded.some(boundsWidth), `${long} has a bounded width to clip at`).toBe(true);
  });

  it("Implicit a short name shows whole", () => {
    const first = resolvedMember("1", 3, { 0: 12 });
    showGroup([first, member("2", 2)]);
    const [answer] = expectedAnswers(first);
    expect(chipIn(underHeading(first), answer!.option.name, answer!.text)).toBeDefined();
  });
});

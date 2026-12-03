import { readFileSync } from "node:fs";
import path from "node:path";

import type { ReactNode } from "react";

import { cleanup, render, screen, within } from "@testing-library/react";
import fc from "fast-check";
import { getAddress } from "viem";
import { gnosis } from "viem/chains";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import type { SessionChartData, SessionDetail, SessionStats } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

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
  useLiquidityPools: () => fake.ok(undefined),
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
const GROUP_HEADER_SOURCE = readFileSync(path.join(import.meta.dirname, "../GroupHeader.tsx"), "utf8");

/** A colour no other option of the group has, so the group keeps every option's own colour. */
const ownColor = (id: string, index: number) =>
  `#${(0x1f2f3f + Number(id) * 0x0b0000 + index * 0x000b0b).toString(16).padStart(6, "0")}`;

function member(id: string, outcomeCount: number, colors: readonly string[] = []): Member {
  const base = groupSession(id, outcomeCount, {
    openedAt: new Date(NOW - 6 * DAY),
    closesAt: new Date(NOW + 3 * DAY),
  });
  const detail = {
    ...base,
    options: base.options.map((option, index) => ({
      ...option,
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
  colors: readonly string[] = [],
): Member {
  const winners = Object.keys(answers).map(Number);
  const shape = member(id, outcomeCount, colors);
  const children = Object.fromEntries(
    winners.map((winner) => [winner, childAt(shape.detail, winner, answers[winner]!)]),
  );
  return { ...shape, parent: resolvedTo(outcomeCount, winners), children };
}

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
  return screen.getByRole("heading", { level: 1 }).closest("header")!;
}

afterEach(cleanup);

/** The list item on the card that holds the question, outermost first. */
function itemOf(card: HTMLElement, question: string) {
  const items = within(card)
    .queryAllByRole("listitem")
    .filter((item) => item.textContent!.includes(question));
  expect(items.length, `an item on the card for ${question}`).toBeGreaterThan(0);
  return items[0]!;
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

/** The element that holds `text` in one of its own text nodes. */
function holderOf(chip: HTMLElement, text: string) {
  return (
    [chip, ...chip.querySelectorAll<HTMLElement>("*")].find((element) =>
      [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.includes(text)),
    ) ?? chip
  );
}

/** `#rrggbb` for a hex, rgb() or black/white colour; null for anything else. */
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

/** The colour an element declares for `kind`, from its style (custom properties resolved) or a colour class. */
function declaredColor(element: Element, kind: "text" | "background" | "fill"): string | null {
  if (!(element instanceof HTMLElement || element instanceof SVGElement)) return null;
  const html = element instanceof HTMLElement ? element : null;
  const properties =
    kind === "text" ? ["color"] : kind === "background" ? ["background-color", "background"] : ["fill"];
  for (const property of properties) {
    const raw = element.style.getPropertyValue(property);
    if (!raw) continue;
    const color = hexOf(html ? resolved(raw, html) : raw);
    if (color) return color;
  }
  if (kind === "fill") {
    const fill = element.getAttribute("fill");
    if (fill) return hexOf(fill);
  }
  const prefix = kind === "text" ? "text" : kind === "background" ? "bg" : "fill";
  for (const name of element.classList) {
    const match = new RegExp(`^${prefix}-(?:\\[(#[0-9a-fA-F]{3,6})\\]|(white|black))$`).exec(name);
    if (match) return hexOf(match[1] ?? match[2]!);
  }
  return null;
}

/** The nearest declared colour of `kind`, from `element` up to `limit`. */
function effectiveColor(element: HTMLElement, limit: HTMLElement, kind: "text" | "background") {
  for (let node: HTMLElement | null = element; node && node !== limit.parentElement; node = node.parentElement) {
    const color = declaredColor(node, kind);
    if (color) return color;
  }
  return null;
}

/** The largest element around the chip that holds this answer and no other's. */
function unitOf(item: HTMLElement, chip: HTMLElement, others: readonly string[]) {
  let unit = chip;
  for (let node = chip.parentElement; node && node !== item; node = node.parentElement) {
    if (others.some((other) => named(other).test(node.textContent ?? ""))) break;
    unit = node;
  }
  return unit;
}

/** Whether the answer has an element with no text painted in `color`: its dot. */
function hasDot(unit: HTMLElement, color: string) {
  return [...unit.querySelectorAll("*")].some(
    (element) =>
      (element.textContent ?? "").trim() === "" &&
      (declaredColor(element, "background") === color ||
        declaredColor(element, "fill") === color ||
        (element instanceof SVGElement && declaredColor(element, "text") === color)),
  );
}

/** Black on a colour whose BT.601 luma is above 0.6, white on any other. */
function lumaText(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#000000" : "#ffffff";
}

/** Asserts the answer reads "name | answer" under the item, with its dot, on its colour, in readable text. */
function expectChip(item: HTMLElement, name: string, answer: string, color: string, others: readonly string[]) {
  const chip = chipIn(item, name, answer);
  expect(chip, `${name} | ${answer}`).toBeDefined();
  expect(hasDot(unitOf(item, chip!, others), color), `${name} has its colour dot`).toBe(true);
  for (const text of [name, answer]) {
    const holder = holderOf(chip!, text);
    const background = effectiveColor(holder, item, "background");
    const foreground = effectiveColor(holder, item, "text");
    expect(background, `${text} sits on ${name}'s colour`).toBe(color);
    expect(foreground, `${text} has a text colour`).not.toBeNull();
    expect(foreground, `${text} is white, or black on a light colour`).toBe(lumaText(background!));
  }
  return chip!;
}

interface Fiber {
  type: unknown;
  return: Fiber | null;
  child: Fiber | null;
  sibling: Fiber | null;
  stateNode: unknown;
}

const isFiber = (value: unknown): value is Fiber =>
  typeof value === "object" && value !== null && "return" in value && "child" in value && "type" in value;

function fiberOf(node: Element): Fiber | null {
  const key = Object.keys(node).find((name) => name.startsWith("__reactFiber$"));
  const value: unknown = key ? Reflect.get(node, key) : undefined;
  return isFiber(value) ? value : null;
}

/** The function a component fiber renders, through memo and forwardRef. */
function componentOf(type: unknown): { name: string } | null {
  if (typeof type === "function") return type;
  if (typeof type === "object" && type !== null) {
    const inner: unknown = Reflect.get(type, "type") ?? Reflect.get(type, "render");
    return inner === undefined ? null : componentOf(inner);
  }
  return null;
}

/** The text of every DOM node the fiber renders. */
function renderedText(fiber: Fiber): string {
  let text = "";
  const visit = (node: Fiber | null) => {
    for (let each = node; each; each = each.sibling) {
      if (each.stateNode instanceof Node && !(each.stateNode instanceof Document)) {
        text += each.stateNode.textContent ?? "";
      } else {
        visit(each.child);
      }
    }
  };
  if (fiber.stateNode instanceof Node) return fiber.stateNode.textContent ?? "";
  visit(fiber.child);
  return text;
}

const definedIn = (source: string, name: string) =>
  new RegExp(`(function\\s+${name}\\b|(const|let|var|class)\\s+${name}\\b)`).test(source);

/** The components between the chip's DOM and GroupHeader that render only this answer and are defined elsewhere. */
function sharedChipComponents(chip: HTMLElement, name: string, others: readonly string[]) {
  const found = new Set<{ name: string }>();
  for (let fiber = fiberOf(chip); fiber; fiber = fiber.return) {
    const component = componentOf(fiber.type);
    if (!component) continue;
    if (component.name === "GroupHeader") return found;
    const text = renderedText(fiber);
    if (!named(name).test(text) || others.some((other) => named(other).test(text))) continue;
    if (!definedIn(GROUP_HEADER_SOURCE, component.name)) found.add(component);
  }
  return new Set<{ name: string }>();
}

describe("group top card answers acceptance", () => {
  it("A1 a resolved member lists each winner and its answer, with its dot, under its question; a trading member none", () => {
    const first = resolvedMember("1", 6, { 2: 7, 5: 4 });
    const second = member("2", 3);
    const card = showGroup([first, second]);

    const one = itemOf(card, questionOf("1"));
    const two = itemOf(card, questionOf("2"));
    const answers = expectedAnswers(first);
    expect(answers.map(({ option }) => option.name)).toEqual(["Event 1.2", "Event 1.5"]);
    for (const { option, text } of answers) {
      expectChip(
        one,
        option.name,
        text,
        option.color,
        answers.filter((each) => each.option !== option).map((each) => each.option.name),
      );
    }
    expect(two.textContent).not.toContain("|");
    for (const option of second.detail.options) expect(two.textContent).not.toMatch(named(option.name));
  });

  it("A1 property: each resolved member's winners and answers sit under its own question, nothing under the rest", () => {
    const memberArb = fc.record({
      outcomes: fc.integer({ min: 1, max: 4 }),
      resolved: fc.boolean(),
      winnerMask: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
      values: fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 4, maxLength: 4 }),
    });
    fc.assert(
      fc.property(fc.array(memberArb, { minLength: 2, maxLength: 3 }), (specs) => {
        cleanup();
        const members = specs.map((spec, index) => {
          const id = String(index + 1);
          if (!spec.resolved) return member(id, spec.outcomes);
          const winners = Array.from({ length: spec.outcomes }, (_, outcome) => outcome).filter(
            (outcome) => outcome === 0 || spec.winnerMask[outcome],
          );
          return resolvedMember(id, spec.outcomes, Object.fromEntries(winners.map((w) => [w, spec.values[w]!])));
        });
        const card = showGroup(members);
        members.forEach((each, index) => {
          const item = itemOf(card, each.detail.question);
          const answers = expectedAnswers(each);
          for (const { option, text } of answers) {
            const others = answers.filter((other) => other.option !== option).map((other) => other.option.name);
            expectChip(item, option.name, text, option.color, others);
          }
          if (!specs[index]!.resolved) expect(item.textContent).not.toContain("|");
          for (const other of members) {
            if (other === each) continue;
            for (const option of other.detail.options) expect(item.textContent).not.toMatch(named(option.name));
          }
        });
      }),
      { numRuns: 12, seed: 20261204 },
    );
  });

  it("A2 a member resolved Invalid shows the Invalid pill and its payouts line under its question", () => {
    const first: Member = { ...member("1", 3), parent: invalidParent(3) };
    const second = member("2", 3);
    const card = showGroup([first, second]);

    const payouts = sessionResults(first.parent, first.children, first.detail.options)?.invalidPayouts;
    expect(payouts).toBeTruthy();
    const one = itemOf(card, questionOf("1"));
    const pill = render(<StatusChip tone="attention" label="Invalid" />).container.innerHTML;
    expect(one.innerHTML).toContain(pill);
    expect(one.textContent).toContain(payouts!);
    const two = itemOf(card, questionOf("2"));
    expect(two.textContent).not.toContain("Invalid");
    expect(two.textContent).not.toContain(payouts!);
  });

  it("A3 each answer on the card is one shared component, defined outside GroupHeader, inside that question's item", () => {
    const first = resolvedMember("1", 6, { 2: 7, 5: 4 }, [
      "#336699",
      "#22aa55",
      "#e8c547",
      "#aa3344",
      "#7744aa",
      "#1b2a6b",
    ]);
    const second = member("2", 2);
    const card = showGroup([first, second]);

    const one = itemOf(card, questionOf("1"));
    const answers = expectedAnswers(first);
    const shared = answers.map(({ option, text }) => {
      const others = answers.filter((each) => each.option !== option).map((each) => each.option.name);
      const chip = expectChip(one, option.name, text, option.color, others);
      return sharedChipComponents(chip, option.name, others);
    });
    const common = [...shared[0]!].filter((component) => shared.every((each) => each.has(component)));
    expect(common.length, "one component, defined outside GroupHeader, renders each answer").toBeGreaterThan(0);
  });

  it("A3 property: a chip reads name | answer on the option's colour, its text readable on it", () => {
    const hex = fc
      .array(fc.integer({ min: 0, max: 255 }), { minLength: 3, maxLength: 3 })
      .map((parts) => `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`);
    fc.assert(
      fc.property(hex, fc.integer({ min: 0, max: 100 }), (color, value) => {
        cleanup();
        const first = resolvedMember("1", 1, { 0: value }, [color]);
        const second = member("2", 2);
        const card = showGroup([first, second]);
        const item = itemOf(card, questionOf("1"));
        const [answer] = expectedAnswers(first);
        expectChip(item, "Event 1.0", answer!.text, color, []);
      }),
      { numRuns: 15, seed: 20261205 },
    );
  });

  it("Implicit a winner whose read failed shows Result unknown in its own chip, not a value", () => {
    const shape = member("1", 6);
    const first: Member = {
      ...shape,
      parent: resolvedTo(6, [2, 5]),
      children: { 2: childAt(shape.detail, 2, 7), 5: { deployed: false } },
    };
    const second = member("2", 2);
    const card = showGroup([first, second]);

    const one = itemOf(card, questionOf("1"));
    const [read] = expectedAnswers(first);
    expect(read!.option.name).toBe("Event 1.2");
    expect(chipIn(one, "Event 1.2", read!.text)).toBeDefined();
    expect(chipIn(one, "Event 1.5", "Result unknown"), "Event 1.5 | Result unknown").toBeDefined();
    const shown = [...one.textContent!.matchAll(/Event 1\.5(?!\d)\s*\|\s*/g)];
    expect(shown.length).toBeGreaterThan(0);
    for (const match of shown) {
      expect(one.textContent!.slice(match.index + match[0].length)).toMatch(/^Result unknown/);
    }
  });
});

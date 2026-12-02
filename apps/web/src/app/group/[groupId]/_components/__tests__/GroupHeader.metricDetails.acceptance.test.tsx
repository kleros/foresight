import type { ReactNode } from "react";

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc from "fast-check";
import { getAddress } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices } from "@/features/liquidity/api/getParentPrices";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useSessionGroup, type SessionGroup } from "@/features/sessions/api/getSessionGroup";
import { useSessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import type { SessionDetail, SessionStats } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { GroupPage } from "../GroupPage";
import { useSettlement } from "../useSettlement";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("wagmi", () => ({ useAccount: vi.fn() }));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => "0xfac7000000000000000000000000000000000001",
  tradeExecutorFactoryAddress: () => "0xfac7000000000000000000000000000000000002",
}));
vi.mock("@/features/sessions/api/getSessionGroup", () => ({ useSessionGroup: vi.fn() }));
vi.mock("@/features/sessions/api/getSession", () => ({ useSession: vi.fn() }));
vi.mock("@/features/sessions/api/getSessionStats", () => ({ useSessionStats: vi.fn() }));
vi.mock("@/features/sessions/api/getSessionChart", () => ({ useSessionChart: vi.fn() }));
vi.mock("@/features/sessions/api/getSessionLedger", () => ({ useSessionLedger: vi.fn() }));
vi.mock("@/features/liquidity/api/getParentPrices", () => ({ useParentPrices: vi.fn() }));
vi.mock("@/features/liquidity/api/getLiquidityPools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/liquidity/api/getLiquidityPools")>()),
  useLiquidityPools: vi.fn(),
}));
vi.mock("@/features/resolution/api/useSessionResolution", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/resolution/api/useSessionResolution")>()),
  useSessionResolution: vi.fn(),
}));
vi.mock("../useSettlement", () => ({ useSettlement: vi.fn() }));
vi.mock("../GroupTradeHistory", () => ({ GroupTradeHistory: () => null }));
vi.mock("../useGroupRedeem", () => ({ useGroupRedeem: vi.fn(() => ({ owner: undefined, isWrongChain: false })) }));
vi.mock("@/features/sessions/api/getIndexerLag", () => ({ useIndexerBehind: vi.fn(() => false) }));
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

const WAD = 10n ** 18n;
const DAY = 86_400_000;
const NOW = Date.now();
const questionOf = (id: string) => `Which talks on stage ${id} rate highest?`;

type StatsRead = { data: SessionStats | undefined; isError: boolean };

interface Member {
  detail: SessionDetail;
  stats: StatsRead;
}

const world: { group: SessionGroup; members: Member[] } = {
  group: { id: "g", title: "", members: [] },
  members: [],
};

/**
 * A member whose volume and notional volume are whole collateral amounts.
 * One underlying is 1/outcomeCount collateral, so the stats hold amount × outcomeCount underlying.
 */
function member(
  id: string,
  outcomeCount: number,
  { volume = 0, notional = 0, stats }: { volume?: number; notional?: number; stats?: StatsRead } = {},
): Member {
  const base = groupSession(id, outcomeCount, {
    openedAt: new Date(NOW - 3 * DAY),
    closesAt: new Date(NOW + 3 * DAY),
  });
  const detail = {
    ...base,
    options: base.options.map((option) => ({ ...option, market: getAddress(option.market) })),
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: getAddress("0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1"),
    description: null,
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
  const underlying = (amount: number) => BigInt(amount) * BigInt(outcomeCount) * WAD;
  return {
    detail,
    stats: stats ?? {
      data: { traders: 1, volumeUnderlying: underlying(volume), volumeOutcome: underlying(notional), pools: [] },
      isError: false,
    },
  };
}

function group(members: Member[]) {
  world.group = {
    id: "0xdeployer-devcon-8",
    title: "Devcon 8 events",
    members: members.map((each) => ({ id: each.detail.id, parentMarket: each.detail.parentMarket })),
  };
  world.members = members;
}

const byMarket = (parentMarket: string | undefined) =>
  world.members.find((each) => each.detail.parentMarket.toLowerCase() === parentMarket?.toLowerCase());
const byId = (id: unknown) => world.members.find((each) => each.detail.id === String(id));
const ok = <T,>(data: T | undefined) => ({ data, isError: false, isPending: data === undefined });
const NO_CHART: never[] = [];
const OPEN = { parent: { resolved: false }, children: {}, recheckParent: undefined };

beforeEach(() => {
  vi.mocked(useIndexerBehind).mockReturnValue(false);
  vi.mocked(useAccount).mockImplementation(() => ({ address: undefined }) as never);
  vi.mocked(useSessionGroup).mockImplementation(() => ok(world.group) as never);
  vi.mocked(useSession).mockImplementation((parentMarket) => ok(byMarket(parentMarket)?.detail) as never);
  vi.mocked(useSessionStats).mockImplementation((id) => (byId(id)?.stats ?? ok(undefined)) as never);
  vi.mocked(useSessionChart).mockImplementation(() => ok(NO_CHART) as never);
  vi.mocked(useLiquidityPools).mockImplementation(() => ok(undefined) as never);
  vi.mocked(useParentPrices).mockImplementation(() => ok(undefined) as never);
  vi.mocked(useSessionResolution).mockImplementation(() => OPEN as never);
  vi.mocked(useSessionLedger).mockImplementation(() => ok(undefined) as never);
  vi.mocked(useSettlement).mockImplementation(() => ok(undefined) as never);
});

afterEach(cleanup);

const STATS = [
  { label: "Volume", name: /^Volume\b/ },
  { label: "Notional volume", name: /^Notional volume\b/ },
] as const;

const header = () => screen.getByRole("heading", { level: 1 }).closest("header")!;
const statButton = (name: RegExp) => within(header()).queryByRole("button", { name });

/** A non-negative amount in the text, not part of a longer or signed number; trailing zero decimals allowed. */
const amount = (value: number) => {
  const digits = value.toLocaleString("en-US").replace(/,/g, ",?");
  return new RegExp(`(?<![\\d.,\\-\u2212])${digits}(?:\\.0+)?(?![\\d,]|\\.\\d)`);
};

/**
 * The elements of the dialog that hold `question` and its figure: the largest part holding no other
 * question, plus the siblings after it up to the first with a digit when that part has none (a dt and its dd).
 */
function rowParts(dialog: HTMLElement, question: string, others: readonly string[]): Element[] {
  const holdsOther = (node: Element) => others.some((other) => node.textContent!.includes(other));
  let anchor: Element = within(dialog).getByText(question, { exact: false });
  while (anchor !== dialog && anchor.parentElement && !holdsOther(anchor.parentElement)) {
    anchor = anchor.parentElement;
  }
  const parts = [anchor];
  if (/\d/.test(anchor.textContent!.replace(question, ""))) return parts;
  for (let next = anchor.nextElementSibling; next && !holdsOther(next); next = next.nextElementSibling) {
    parts.push(next);
    if (/\d/.test(next.textContent!)) break;
  }
  return parts;
}

function rowText(dialog: HTMLElement, question: string, questions: readonly string[]): string {
  const others = questions.filter((other) => other !== question);
  return rowParts(dialog, question, others)
    .map((part) => part.textContent!)
    .join(" ")
    .replace(question, "");
}

/** The dialog's text outside every question's row. */
function outsideRows(dialog: HTMLElement, questions: readonly string[]): string {
  const parts = questions.flatMap((question) =>
    rowParts(
      dialog,
      question,
      questions.filter((other) => other !== question),
    ),
  );
  const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!parts.some((part) => part.contains(node))) text += ` ${node.textContent}`;
  }
  return text;
}

async function open(name: RegExp) {
  const user = userEvent.setup();
  const button = statButton(name);
  expect(button).not.toBeNull();
  await user.click(button!);
  return { user, button: button!, dialog: screen.getByRole("dialog") };
}

/** Each question's row holds its own figure, the total sits outside the rows, and the header shows that total. */
function expectBreakdown(dialog: HTMLElement, stat: RegExp, questions: readonly string[], figures: readonly number[]) {
  const total = figures.reduce((sum, figure) => sum + figure, 0);
  questions.forEach((question, index) => {
    expect(rowText(dialog, question, questions)).toMatch(amount(figures[index]!));
  });
  expect(outsideRows(dialog, questions)).toMatch(amount(total));
  expect(statButton(stat)!.textContent).toMatch(amount(total));
}

describe("group header volume breakdown acceptance", () => {
  it("A1 Volume opens a dialog listing each question with its own volume and the group total (10, 5, total 15)", async () => {
    group([member("13", 2, { volume: 10 }), member("14", 3, { volume: 5 })]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const { dialog } = await open(/^Volume\b/);
    expectBreakdown(dialog, /^Volume\b/, [questionOf("13"), questionOf("14")], [10, 5]);
  });

  it("A1 Notional volume opens a dialog listing each question with its own notional volume and the group total", async () => {
    group([member("13", 2, { volume: 10, notional: 7 }), member("14", 3, { volume: 5, notional: 4 })]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const { dialog } = await open(/^Notional volume\b/);
    expectBreakdown(dialog, /^Notional volume\b/, [questionOf("13"), questionOf("14")], [7, 4]);
  });

  it("A1 a group of three questions lists all three in the Volume dialog", async () => {
    const members = [member("13", 2, { volume: 10 }), member("14", 3, { volume: 5 }), member("15", 4, { volume: 2 })];
    group(members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const { dialog } = await open(/^Volume\b/);
    expectBreakdown(
      dialog,
      /^Volume\b/,
      members.map((each) => each.detail.question),
      [10, 5, 2],
    );
  });

  it("A1 implicit: over generated volumes, each dialog's rows hold their figures and its total equals the header figure", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            outcomeCount: fc.integer({ min: 1, max: 5 }),
            volume: fc.integer({ min: 0, max: 999 }),
            notional: fc.integer({ min: 0, max: 999 }),
          }),
          { minLength: 1, maxLength: 3 },
        ),
        fc.constantFrom(...STATS),
        async (specs, stat) => {
          cleanup();
          const members = specs.map((spec, index) =>
            member(String(21 + index), spec.outcomeCount, { volume: spec.volume, notional: spec.notional }),
          );
          group(members);
          render(<GroupPage groupId="0xdeployer-devcon-8" />);

          const { dialog } = await open(stat.name);
          const figures = specs.map((spec) => (stat.label === "Volume" ? spec.volume : spec.notional));
          expectBreakdown(
            dialog,
            stat.name,
            members.map((each) => each.detail.question),
            figures,
          );
        },
      ),
      { numRuns: 25, endOnFailure: true },
    );
  });

  it("A2 the figures are not buttons while a question's stats are unread, and are once every one is read", () => {
    group([member("13", 2, { volume: 10 }), member("14", 3, { stats: { data: undefined, isError: false } })]);
    const { unmount } = render(<GroupPage groupId="0xdeployer-devcon-8" />);
    for (const { name } of STATS) expect(statButton(name)).toBeNull();
    expect(within(header()).getByText(/^Volume/)).toBeTruthy();
    unmount();

    group([member("13", 2, { volume: 10 }), member("14", 3, { volume: 5 })]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    for (const { name } of STATS) expect(statButton(name)).not.toBeNull();
  });

  it("A2 the figures are not buttons when a question's stats failed to read", () => {
    group([
      member("13", 2, { volume: 10 }),
      member("14", 3, {
        stats: {
          data: { traders: 1, volumeUnderlying: 15n * WAD, volumeOutcome: 15n * WAD, pools: [] },
          isError: true,
        },
      }),
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    for (const { name } of STATS) expect(statButton(name)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("A3 each dialog closes on Escape and returns focus to the figure that opened it", async () => {
    for (const { name } of STATS) {
      cleanup();
      group([member("13", 2, { volume: 10, notional: 7 }), member("14", 3, { volume: 5, notional: 4 })]);
      render(<GroupPage groupId="0xdeployer-devcon-8" />);

      const { user, dialog } = await open(name);
      const inside = dialog.contains(document.activeElement)
        ? document.activeElement
        : (within(dialog).queryAllByRole("button")[0] ?? dialog);
      if (inside instanceof HTMLElement) inside.focus();
      expect(dialog.contains(document.activeElement)).toBe(true);
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(statButton(name));
    }
  });
});

import type { ReactNode } from "react";

import { cleanup, render, screen, within } from "@testing-library/react";
import { getAddress } from "viem";
import { gnosis } from "viem/chains";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import { AnswerChip } from "@/features/sessions/components/AnswerChip";
import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";
import { groupColors } from "@/features/sessions/utils/sessionGroup";

import type { ChildResolution, ParentResolution, SessionResolution } from "@/types/sessionResolution";

import { GroupPage } from "../GroupPage";

interface Member {
  detail: SessionDetail;
  parent: ParentResolution;
  children: SessionResolution["children"] | undefined;
}

const fake = vi.hoisted(() => {
  const stats = { traders: 0, volumeUnderlying: 0n, volumeOutcome: 0n, pools: [] };
  const chart: never[] = [];
  const state: { group: SessionGroup | undefined; members: Member[] } = { group: undefined, members: [] };
  return {
    state,
    stats,
    chart,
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
vi.mock("wagmi", () => ({ useAccount: () => ({ address: undefined }) }));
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
  useSessionStats: () => fake.ok(fake.stats),
}));
vi.mock("@/features/sessions/api/getSessionChart", () => ({ useSessionChart: () => fake.ok(fake.chart) }));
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
const questionOf = (id: string) => `Which talks on stage ${id} rate highest?`;

function detailOf(id: string, outcomeCount: number): SessionDetail {
  const base = groupSession(id, outcomeCount, { openedAt: new Date(NOW - 6 * DAY), closesAt: new Date(NOW - DAY) });
  return {
    ...base,
    options: base.options.map((option) => ({ ...option, market: getAddress(option.market) })),
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: getAddress("0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1"),
    description: `Stage ${id}.`,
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
}

const resolvedTo = (outcomeCount: number, winners: readonly number[]): ParentResolution => ({
  resolved: true,
  invalid: false,
  winningOutcomes: [...winners],
  payoutNumerators: [...Array.from({ length: outcomeCount }, (_, index) => (winners.includes(index) ? 1n : 0n)), 0n],
  payoutDenominator: BigInt(winners.length),
});

const childAt = (detail: SessionDetail, outcomeIndex: number, value: number): ChildResolution => ({
  deployed: true,
  market: detail.options[outcomeIndex]!.market,
  resolved: true,
  invalid: false,
  finalValue: value,
  payoutNumerators: [BigInt(100 - value), BigInt(value), 0n],
  payoutDenominator: 100n,
});

function setGroup(members: Member[]) {
  fake.state.group = {
    id: "0xdeployer-devcon-8",
    title: "Devcon 8 events",
    members: members.map((each) => ({ id: each.detail.id, parentMarket: each.detail.parentMarket })),
  };
  fake.state.members = members;
}

const itemOf = (question: string) => {
  const card = screen.getByRole("heading", { level: 1 }).closest("header")!;
  return within(card)
    .getAllByRole("listitem")
    .find((item) => item.textContent!.includes(question))!;
};

/** The component that renders `element` as its root. */
const renderedBy = (element: Element): unknown => {
  const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
  const fiber: unknown = key ? Reflect.get(element, key) : undefined;
  const owner: unknown = typeof fiber === "object" && fiber !== null ? Reflect.get(fiber, "return") : undefined;
  return typeof owner === "object" && owner !== null ? Reflect.get(owner, "type") : undefined;
};

afterEach(cleanup);

describe("group card answers", () => {
  it("shows a winner's answer once its child read lands after the parent resolved", () => {
    const one = detailOf("1", 3);
    const two = detailOf("2", 2);
    const first: Member = { detail: one, parent: resolvedTo(3, [1]), children: undefined };
    setGroup([first, { detail: two, parent: { resolved: false }, children: {} }]);
    const { rerender } = render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(itemOf(questionOf("1")).textContent).not.toContain("|");

    first.children = { 1: childAt(one, 1, 7) };
    rerender(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(itemOf(questionOf("1")).textContent).toMatch(/Event 1\.1\s*\|\s*7(?!\d)/);
  });

  it("paints each chip in the group's colour for its option, as the chart does", () => {
    const one = detailOf("1", 2);
    const two = detailOf("2", 2);
    setGroup([
      { detail: one, parent: resolvedTo(2, [0]), children: { 0: childAt(one, 0, 40) } },
      { detail: two, parent: resolvedTo(2, [1]), children: { 1: childAt(two, 1, 60) } },
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    const colors = groupColors([one, two]);
    const shared = one.options[0]!.color;
    const recolored = colors[two.options[1]!.market.toLowerCase()]!;
    expect(recolored).not.toBe(shared);

    const chip = within(itemOf(questionOf("2"))).getByText("Event 2.1 |").parentElement!;
    const probe = document.createElement("span");
    probe.style.backgroundColor = recolored;
    expect(chip.style.backgroundColor).toBe(probe.style.backgroundColor);
  });

  it("names each question's results list by that question, one list for members that share it", () => {
    const one = detailOf("1", 2);
    const two = { ...detailOf("2", 2), question: questionOf("1") };
    const three = detailOf("3", 2);
    setGroup([
      { detail: one, parent: resolvedTo(2, [0]), children: { 0: childAt(one, 0, 40) } },
      { detail: two, parent: resolvedTo(2, [1]), children: { 1: childAt(two, 1, 60) } },
      { detail: three, parent: resolvedTo(2, [0]), children: { 0: childAt(three, 0, 20) } },
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const shared = screen.getByRole("list", { name: questionOf("1") });
    expect(shared.textContent).toMatch(/Event 1\.0\s*\|\s*40(?!\d)/);
    expect(shared.textContent).toMatch(/Event 2\.1\s*\|\s*60(?!\d)/);
    expect(screen.getByRole("list", { name: questionOf("3") }).textContent).toMatch(/Event 3\.0\s*\|\s*20(?!\d)/);
  });

  it("keeps a chip's answer whole, cuts only its name, and states both in full on hover", () => {
    const one = detailOf("1", 2);
    const two = detailOf("2", 2);
    setGroup([
      { detail: one, parent: resolvedTo(2, [0]), children: { 0: childAt(one, 0, 40) } },
      { detail: two, parent: { resolved: false }, children: {} },
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const name = within(itemOf(questionOf("1"))).getByText("Event 1.0 |");
    const chip = name.parentElement!;
    const answer = within(chip).getByText("40");
    expect(chip).toHaveAttribute("title", "Event 1.0 | 40");
    expect(name).toHaveClass("truncate");
    expect(answer).not.toHaveClass("truncate");
  });

  it("lists a resolved question's winners under its row heading in the card's chip, a trading one none", () => {
    const one = detailOf("1", 3);
    const two = detailOf("2", 2);
    setGroup([
      { detail: one, parent: resolvedTo(3, [1, 2]), children: { 1: childAt(one, 1, 7), 2: childAt(one, 2, 4) } },
      { detail: two, parent: { resolved: false }, children: {} },
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const row = screen.getByRole("list", { name: `${questionOf("1")}: results` });
    expect(row.textContent).toMatch(/Event 1\.1\s*\|\s*7(?!\d)/);
    expect(row.textContent).toMatch(/Event 1\.2\s*\|\s*4(?!\d)/);
    expect(screen.queryByRole("list", { name: `${questionOf("2")}: results` })).toBeNull();
    for (const scope of [row, itemOf(questionOf("1"))]) {
      expect(renderedBy(within(scope).getByText("Event 1.1 |").parentElement!)).toBe(AnswerChip);
    }
  });
});

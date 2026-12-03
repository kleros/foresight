import type { ReactNode } from "react";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { getAddress, type Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices, type ParentPrice } from "@/features/liquidity/api/getParentPrices";
import type { SessionPools } from "@/features/liquidity/types";
import { useEstimateStore } from "@/features/predict/stores/estimateStore";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useSessionGroup, type SessionGroup } from "@/features/sessions/api/getSessionGroup";
import { useSessionLedger, type SessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import type { SessionChartData, SessionDetail, SessionPool, SessionStats } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { executorAddress } from "@/lib/trade-executor/executor";

import type { ParentResolution, SessionResolution } from "@/types/sessionResolution";

import { splitDescriptions } from "../descriptions";
import { GroupPage } from "../GroupPage";
import { settlementOf, type Settlement } from "../settlement";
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
const ownership = vi.hoisted(() => ({ heldElsewhere: false }));
vi.mock("@/features/predict/run/ownership", () => ({
  tabOwnership: () => ({
    heldElsewhere: () => Promise.resolve(ownership.heldElsewhere),
    heldHere: () => false,
    claim: () => Promise.resolve(() => {}),
  }),
}));
vi.mock("@/components/wallet/EnsureChain", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/app/market/[parentMarket]/_components/useOptionPositions", () => ({ useOptionPositions: () => ({}) }));
vi.mock("@/features/sessions/components/SessionChart", () => ({
  SessionChart: ({
    data,
    startTime,
    endTime,
  }: {
    data: SessionChartData;
    startTime: number;
    endTime: number | null;
  }) => (
    <div
      data-testid="chart"
      data-start={startTime}
      data-end={endTime ?? "now"}
      data-series={data.map(({ option }) => option.market).join(",")}
      data-colors={data.map(({ option }) => option.color).join(",")}
    />
  ),
}));

const WAD = 10n ** 18n;
const questionOf = (id: string) => `Which talks on stage ${id} rate highest?`;
const OWNER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const TRADE_FACTORY = "0xfac7000000000000000000000000000000000002" as Address;
const DAY = 86_400_000;
const NOW = Date.now();

interface Member {
  detail: SessionDetail | null;
  stats: SessionStats;
  pools: { data: SessionPools | undefined; isError: boolean };
  prices: ParentPrice[];
  parent: ParentResolution | Error;
  children: SessionResolution["children"];
  chart: SessionChartData;
  ledger: SessionLedger;
  settlement?: Settlement;
}

const world: { group: SessionGroup; members: Map<string, Member>; connected: boolean } = {
  group: { id: "g", title: "", members: [] },
  members: new Map(),
  connected: true,
};

/** A member as its session page reads it; markets and tokens checksummed, as chain reads return them. */
function member(
  id: string,
  outcomeCount: number,
  {
    prices = Array.from({ length: outcomeCount }, () => 1 / outcomeCount),
    liquidity = WAD,
    opensAgoDays = 3,
    closesInDays = 3,
    hasLiquidity = true,
    parent = { resolved: false } as ParentResolution | Error,
    ledger = { splitCost: 0n, balances: {} } as SessionLedger,
    volume = 0n,
  } = {},
): Member {
  const base = groupSession(id, outcomeCount, {
    openedAt: new Date(NOW - opensAgoDays * DAY),
    closesAt: new Date(NOW + closesInDays * DAY),
  });
  const options = base.options.map((option) => ({
    ...option,
    market: getAddress(option.market),
    upToken: getAddress(option.upToken!),
    downToken: getAddress(option.downToken!),
    underlyingToken: getAddress(option.underlyingToken!),
  }));
  const detail = {
    ...base,
    options,
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: OWNER,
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
  const pools: SessionPool[] = options.map((option) => ({
    id: option.upToken.toLowerCase() as Address,
    market: option.market.toLowerCase() as Address,
    side: "UP",
    outcomeToken: option.upToken.toLowerCase() as Address,
    underlyingToken: option.underlyingToken.toLowerCase() as Address,
    underlyingPerOutcome: WAD / 2n,
    volumeUnderlying: 0n,
    volumeOutcome: 0n,
  }));
  return {
    detail,
    stats: { traders: 1, volumeUnderlying: volume, volumeOutcome: volume, pools },
    pools: {
      data: {
        session: {
          chainId: 100,
          parentMarket: detail.parentMarket,
          collateral: "0xaf204776c7245bf4147c2612bf6e5972ee483701",
          parentInvalid: OWNER,
          branches: [],
        },
        branches: options.map(() => ({
          up: hasLiquidity
            ? { status: "live", sqrtPriceX96: 1n, liquidity: 1n, tickSpacing: 60 }
            : { status: "empty", sqrtPriceX96: 1n, tickSpacing: 60 },
          down: { status: "missing" },
        })),
      },
      isError: false,
    },
    prices: prices.map((price, outcomeIndex) => ({ outcomeIndex, price, liquidity })),
    parent,
    children: {},
    chart: [],
    ledger,
  };
}

function group(title: string, members: Member[]) {
  world.group = {
    id: "0xdeployer-devcon-8",
    title,
    members: members.map((each, index) => ({
      id: each.detail?.id ?? String(900 + index),
      parentMarket: each.detail?.parentMarket ?? getAddress(`0x${String(900 + index).padStart(40, "b")}`),
    })),
  };
  world.members = new Map(members.map((each, index) => [world.group.members[index]!.parentMarket.toLowerCase(), each]));
}

const of = (parentMarket: string | undefined) =>
  parentMarket ? world.members.get(parentMarket.toLowerCase()) : undefined;
const byId = (id: string | undefined) => [...world.members.values()].find((each) => each.detail?.id === id);
const ok = <T,>(data: T | undefined) => ({ data, isError: false, isPending: data === undefined });

beforeEach(() => {
  world.connected = true;
  vi.mocked(useIndexerBehind).mockReturnValue(false);
  vi.mocked(useAccount).mockImplementation(() => ({ address: world.connected ? OWNER : undefined }) as never);
  vi.mocked(useSessionGroup).mockImplementation(() => ok(world.group) as never);
  vi.mocked(useSession).mockImplementation((parentMarket) => ok(of(parentMarket)?.detail) as never);
  vi.mocked(useSessionStats).mockImplementation((id) => ok(byId(id)?.stats) as never);
  vi.mocked(useSessionChart).mockImplementation((session) => ok(byId(session?.id)?.chart) as never);
  vi.mocked(useLiquidityPools).mockImplementation(
    (markets) => (of(markets?.parentMarket)?.pools ?? ok(undefined)) as never,
  );
  vi.mocked(useParentPrices).mockImplementation((session) => ok(of(session?.parentMarket)?.prices) as never);
  vi.mocked(useSessionResolution).mockImplementation(
    (read) =>
      ({
        parent: [...world.members.values()].find((each) => each.detail?.id === String(read?.sessionId))?.parent,
        children: byId(String(read?.sessionId))?.children,
        recheckParent: undefined,
      }) as never,
  );
  vi.mocked(useSessionLedger).mockImplementation(
    (id, executor) => ok(executor === executorAddress(TRADE_FACTORY, OWNER) ? byId(id)?.ledger : undefined) as never,
  );
  vi.mocked(useSettlement).mockImplementation(
    (owner, session) => ok(owner === OWNER ? byId(String(session?.sessionId))?.settlement : undefined) as never,
  );
});

/** A member's part of the one list, under its question. */
const block = (id: string) => screen.getByRole("region", { name: questionOf(id) });
const events = (id: string) => [...block(id).querySelectorAll<HTMLElement>(":scope > ol > li")];

const header = () => screen.getByRole("heading", { level: 1 }).closest("header")!;
const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const SDAI = getAddress("0xaf204776c7245bf4147c2612bf6e5972ee483701");
const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n],
  payoutDenominator: 1n,
};

/** A member on sDAI whose every event sits at 50 on the chart. */
function priced(id: string, outcomeCount: number, options: Parameters<typeof member>[2] = {}): Member {
  const each = member(id, outcomeCount, options);
  const detail = { ...each.detail!, collateralToken: SDAI };
  return {
    ...each,
    detail,
    chart: detail.options.map((option) => ({ option, points: [{ timestamp: Math.floor(NOW / 1000), value: 50 }] })),
  };
}

function withEstimates(members: Member[]) {
  useEstimateStore.setState({
    estimates: Object.fromEntries(
      members.map((each) => [
        each.detail!.parentMarket.toLowerCase(),
        { [each.detail!.options[0]!.market.toLowerCase()]: 70 },
      ]),
    ),
  });
}

describe("group header copy acceptance", () => {
  it("A1 the header card says the shared description once, and each question with the rest of its own", () => {
    const first = "Every Devcon event. This session covers Sun 1 Nov.";
    const second = "Every Devcon event. This session covers Wed 4 Nov.";
    expect(splitDescriptions([first, second])).toEqual({
      shared: "Every Devcon event.",
      own: ["This session covers Sun 1 Nov.", "This session covers Wed 4 Nov."],
    });

    const [a, b] = [member("13", 2), member("14", 2)];
    a.detail!.description = first;
    b.detail!.description = second;
    group("Devcon 8 events", [a, b]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const card = header();
    const shared = within(card).getAllByText("Every Devcon event.");
    expect(shared).toHaveLength(1);
    expect(card.textContent!.split("Every Devcon event.")).toHaveLength(2);
    for (const question of [questionOf("13"), questionOf("14")]) {
      const h2s = within(card).queryAllByRole("heading", { level: 2 });
      expect(h2s.filter((heading) => heading.textContent!.includes(question))).toEqual([]);
    }
    const item = (question: string) =>
      within(card)
        .getAllByRole("listitem")
        .find((each) => each.textContent!.includes(question));
    const q13 = item(questionOf("13"))!;
    const q14 = item(questionOf("14"))!;
    expect(q13).toBeDefined();
    expect(q14).toBeDefined();
    expect(q13.parentElement).toBe(q14.parentElement);
    const own13 = within(card).getByText("This session covers Sun 1 Nov.");
    const own14 = within(card).getByText("This session covers Wed 4 Nov.");
    expect(follows(shared[0]!, q13)).toBe(true);
    expect(follows(q13, own13)).toBe(true);
    expect(follows(own13, q14)).toBe(true);
    expect(follows(q14, own14)).toBe(true);
  });

  it("A2 the header card holds no Your trades figures, and Your trades shows under the Predict card", () => {
    const members = [
      priced("13", 2, { ledger: { splitCost: WAD, balances: {} } }),
      priced("14", 2, { ledger: { splitCost: WAD, balances: {} } }),
    ];
    group("Devcon 8 events", members);
    withEstimates(members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const card = header();
    const trades = screen.getByRole("region", { name: "Your trades" });
    expect(card.contains(trades)).toBe(false);
    expect(within(card).queryByRole("region", { name: "Your trades" })).toBeNull();
    for (const label of ["Your trades", "Put in", "Positions", "P&L"]) {
      expect(within(card).queryByText(label)).toBeNull();
    }
    expect(within(trades).getByText("Put in")).toBeTruthy();
    expect(follows(screen.getByText("Place your estimates"), trades)).toBe(true);
  });

  it("A3 each question heads its own rows with its event count, and no total count line sits above the list", () => {
    const [a, b] = [member("13", 27), member("14", 24)];
    for (const each of [a, b]) {
      each.detail = { ...each.detail!, itemName: "Film", itemNamePlural: "Films" };
    }
    group("Festival", [a, b]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(within(block("13")).getByText(/^27 films$/i)).toBeTruthy();
    expect(within(block("14")).getByText(/^24 films$/i)).toBeTruthy();
    expect(screen.queryByText(/^51 films$/i)).toBeNull();
    expect(screen.getAllByText(/^\d+ films$/i)).toHaveLength(2);

    const count = within(block("13")).getByText(/^27 films$/i);
    expect(follows(count, events("13")[0]!)).toBe(true);
    cleanup();

    group("Devcon 8 events", [member("13", 27), member("14", 24)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const example = within(block("13")).getByText("27 events");
    expect(follows(example, events("13")[0]!)).toBe(true);
    expect(within(block("14")).getByText("24 events")).toBeTruthy();
    expect(screen.queryByText("51 events")).toBeNull();
  });

  it("A4 an event's decision price shows in its open panel under Decision price, never in the collapsed row", () => {
    group("Devcon 8 events", [member("13", 2, { prices: [0.25, 0.75] })]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const row of events("13")) {
      const toggle = row.querySelector<HTMLElement>("button[aria-expanded]")!;
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(toggle.textContent).not.toMatch(/0\.2500|0\.7500|sDAI|Decision price/);
    }
    const row = events("13").find((each) => within(each).queryByText("Event 13.1"))!;
    const toggle = row.querySelector<HTMLElement>("button[aria-expanded]")!;
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(within(panel).getByText("Decision price")).toBeTruthy();
    expect(within(panel).getByTestId("decision-price").textContent).toBe("0.7500 sDAI");
    expect(toggle.contains(within(panel).getByTestId("decision-price"))).toBe(false);
  });

  it("A5 the page and the Predict card carry none of the cut explaining copy", () => {
    const banned = ["estimates across", "paid once", "Open questions: held tokens at pool prices"];
    const check = () => {
      const text = document.body.textContent!;
      for (const phrase of banned) expect(text).not.toContain(phrase);
      const card = screen.getByText("Place your estimates").closest("[data-predict-dock], section") ?? document.body;
      for (const phrase of banned) expect(card.textContent).not.toContain(phrase);
    };

    const open = [priced("13", 3), priced("14", 2)];
    group("Devcon 8 events", open);
    withEstimates(open);
    const { unmount } = render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(screen.getByRole("button", { name: "Predict 2 estimates" })).toBeTruthy();
    check();
    unmount();

    const resolved = priced("46", 2, { parent: RESOLVED });
    resolved.settlement = settlementOf({
      account: OWNER,
      resolution: { parent: RESOLVED, children: {} },
      splits: [{ transactionHash: "0xs", amount: 3n * WAD }],
      holdings: { parent: [7n * WAD, 0n, 0n], children: {} },
      redeems: [],
    });
    const trading = priced("13", 2, { ledger: { splitCost: WAD, balances: {} } });
    group("Devcon 8 events", [resolved, trading]);
    withEstimates([trading]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(screen.getByRole("region", { name: "Your trades" })).toBeTruthy();
    check();
  });
});

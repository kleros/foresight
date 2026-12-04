import type { ReactNode } from "react";

import { render, screen, waitFor, within } from "@testing-library/react";
import { getAddress, type Address } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices, type ParentPrice } from "@/features/liquidity/api/getParentPrices";
import type { SessionPools } from "@/features/liquidity/types";
import type { GroupRequest } from "@/features/predict/flow/group";
import { writeJournal } from "@/features/predict/run/groupJournal";
import { predictGroupFlowId, predictRunStore } from "@/features/predict/run/interrupted";
import { useEstimateStore } from "@/features/predict/stores/estimateStore";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useSessionGroup, type SessionGroup } from "@/features/sessions/api/getSessionGroup";
import { useSessionLedger, type SessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import type { SessionChartData, SessionDetail, SessionPool, SessionStats } from "@/features/sessions/types";
import { groupOption, groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { executorAddress } from "@/lib/trade-executor/executor";

import type { ParentResolution, SessionResolution } from "@/types/sessionResolution";

import { GroupPage } from "../GroupPage";
import { settlementOf, type Settlement } from "../settlement";
import { useSettlement } from "../useSettlement";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/hooks/useCheckedImage", () => import("@/testing/checkedImage"));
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

/** Gives each option of `each` a market estimate, by outcome index; undefined leaves that option unpriced. */
function estimated(each: Member, values: readonly (number | undefined)[]): Member {
  each.chart = each.detail!.options.map((option, index) => ({
    option,
    points: values[index] === undefined ? [] : [{ timestamp: Math.floor(NOW / 1000), value: values[index] }],
  }));
  return each;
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

describe("the group page lists each member's events within that member, by market estimate", () => {
  const first = () =>
    member("13", 27, {
      prices: Array.from({ length: 27 }, (_, index) => (index === 5 ? 0.09 : 0.03 + index / 10_000)),
    });
  const second = () =>
    member("14", 24, { prices: Array.from({ length: 24 }, (_, index) => (index === 20 ? 0.3 : 0.2 + index / 10_000)) });

  it("lists each member's events under its question, with its event count", () => {
    group("Devcon 8 events", [first(), second()]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(events("13")).toHaveLength(27);
    expect(events("14")).toHaveLength(24);
    expect(within(block("13")).getByText("27 events")).toBeTruthy();
    expect(within(block("14")).getByText("24 events")).toBeTruthy();
  });

  it("orders each block by its own market estimates, highest first, and marks no leader", () => {
    const thirteen = first();
    const fourteen = second();
    estimated(
      thirteen,
      thirteen.detail!.options.map((_, index) => (index === 5 ? 90 : index === 2 ? 40 : undefined)),
    );
    estimated(
      fourteen,
      fourteen.detail!.options.map((_, index) => (index === 20 ? 80 : undefined)),
    );
    group("Devcon 8 events", [thirteen, fourteen]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const [top13, next13] = events("13");
    const [top14] = events("14");
    expect(top13!.textContent).toContain("Event 13.5");
    expect(next13!.textContent).toContain("Event 13.2");
    expect(top14!.textContent).toContain("Event 14.20");
    expect(screen.queryByText("Leads this question")).toBeNull();
    for (const price of screen.getAllByTestId("decision-price")) expect(price.textContent).not.toMatch(/%/);
  });

  it("flags zero-liquidity rows, and every row of a closed session", () => {
    const closed = member("15", 2, { closesInDays: -1, hasLiquidity: false, liquidity: WAD });
    group("Devcon 8 events", [member("16", 2, { liquidity: 0n }), closed]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const row of events("16")) {
      expect(row.textContent).toContain("No liquidity");
      expect(row.textContent).not.toContain("Not trading");
    }
    for (const row of events("15")) {
      expect(row.textContent).not.toContain("Not trading");
      expect(row.textContent).not.toContain("No liquidity");
    }
  });

  it("keeps missing-price flags and preserves the priced outcomes' indexes", () => {
    const sparse = member("39", 4);
    sparse.prices = [
      { outcomeIndex: 0, price: null, liquidity: 0n },
      { outcomeIndex: 1, price: 0.2, liquidity: WAD },
      { outcomeIndex: 2, price: 0.7, liquidity: WAD },
      { outcomeIndex: 3, price: null, liquidity: WAD },
    ];
    group("Devcon 8 events", [sparse]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const rows = events("39");
    expect(rows.map((row) => within(row).getByText(/^Event /).textContent)).toEqual([
      "Event 39.0",
      "Event 39.1",
      "Event 39.2",
      "Event 39.3",
    ]);
    expect(within(rows[0]!).getByText("No price")).toBeTruthy();
    expect(within(rows[0]!).getByText("No liquidity")).toBeTruthy();
    expect(within(rows[0]!).queryByText("Not trading")).toBeNull();
    expect(within(rows[1]!).getByTestId("decision-price").textContent).toBe("0.2000 sDAI");
    expect(within(rows[2]!).getByTestId("decision-price").textContent).toBe("0.7000 sDAI");
    expect(within(rows[3]!).getByText("No price")).toBeTruthy();
    expect(within(rows[3]!).queryByText("No liquidity")).toBeNull();
  });

  it("flags every closed row when none of its parent pools has a price", () => {
    const closed = member("40", 2, { closesInDays: -1, hasLiquidity: false });
    closed.prices = closed.prices.map((price) => ({ ...price, price: null, liquidity: 0n }));
    group("Devcon 8 events", [closed]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const row of events("40")) {
      expect(within(row).getByText("No price")).toBeTruthy();
      expect(within(row).queryByText("Not trading")).toBeNull();
      expect(within(row).getByText("No liquidity")).toBeTruthy();
      expect(within(row).queryByText("Leads this question")).toBeNull();
    }
  });

  it("flags no row of a resolved member, priced or not", () => {
    const resolved = member("48", 2, {
      parent: {
        resolved: true,
        invalid: false,
        winningOutcomes: [0],
        payoutNumerators: [1n, 0n, 0n],
        payoutDenominator: 1n,
      },
    });
    resolved.prices = [
      { outcomeIndex: 0, price: 0.8, liquidity: WAD },
      { outcomeIndex: 1, price: null, liquidity: WAD },
    ];
    group("Devcon 8 events", [resolved]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.getByText("Resolved")).toBeTruthy();
    const rows = events("48");
    expect(within(rows[0]!).getByTestId("decision-price").textContent).toBe("0.8000 sDAI");
    expect(within(rows[1]!).getByText("No price")).toBeTruthy();
    for (const row of rows) expect(within(row).queryByText("Not trading")).toBeNull();
  });

  it("marks no leader in a resolved member or an open one", () => {
    const resolved = member("51", 2, {
      parent: {
        resolved: true,
        invalid: false,
        winningOutcomes: [1],
        payoutNumerators: [0n, 1n, 0n],
        payoutDenominator: 1n,
      },
    });
    resolved.prices = [
      { outcomeIndex: 0, price: 0.8, liquidity: WAD },
      { outcomeIndex: 1, price: 0.1, liquidity: WAD },
    ];
    const open = member("52", 2);
    open.prices = [
      { outcomeIndex: 0, price: 0.3, liquidity: WAD },
      { outcomeIndex: 1, price: 0.6, liquidity: WAD },
    ];
    group("Devcon 8 events", [resolved, open]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(events("51")).toHaveLength(2);
    expect(events("52")).toHaveLength(2);
    expect(screen.queryByText("Leads this question")).toBeNull();
  });

  it("does not flag a pool with 1 wei of liquidity as having none", () => {
    group("Devcon 8 events", [member("49", 2, { liquidity: 1n })]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(events("49")).toHaveLength(2);
    expect(screen.queryByText("No liquidity")).toBeNull();
  });

  it("counts a setting-up member's events by its outcome count, though fewer are listed", () => {
    const setting = member("50", 5);
    setting.detail = { ...setting.detail!, setupComplete: false, options: setting.detail!.options.slice(0, 3) };
    group("Devcon 8 events", [setting]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.getByText("Setting up")).toBeTruthy();
    expect(within(block("50")).getByText("5 events")).toBeTruthy();
    expect(events("50")).toHaveLength(3);
  });

  it("does not flag a member whose status is unknown, or whose pools read failed before its resolution date", () => {
    const unknown = member("17", 2, { parent: new Error("rpc") });
    const unread = { ...member("18", 2), pools: { data: undefined, isError: true } };
    group("Devcon 8 events", [unknown, unread]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(within(block("17")).getByText("Status unknown")).toBeTruthy();
    expect(within(block("18")).queryByText("Trading")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).closest("header")!.textContent).toContain("Trading");
    expect(screen.queryByText("Not trading")).toBeNull();
  });

  it.each([false, true])("keeps trading after closesAt while pools are unread (isError: %s)", (isError) => {
    const unread = { ...member("41", 2, { closesInDays: -1 }), pools: { data: undefined, isError } };
    group("Devcon 8 events", [unread]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.getByText("Trading")).toBeTruthy();
    expect(screen.queryByText("Not trading")).toBeNull();
    expect(screen.queryByText("No liquidity")).toBeNull();
  });

  it("reads an INVALID member's events as Invalid, and leaves the open members' without a result", () => {
    const invalid = member("19", 2, {
      parent: {
        resolved: true,
        invalid: true,
        winningOutcomes: [],
        payoutNumerators: [0n, 0n, 1n],
        payoutDenominator: 1n,
      },
    });
    group("Devcon 8 events", [member("20", 3), invalid, member("21", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const row of events("19")) expect(row.textContent).toContain("Invalid");
    for (const row of [...events("20"), ...events("21")]) expect(row.textContent).not.toMatch(/Invalid|selected/);
  });

  it("draws one chart over every member's events, from the earliest opening", async () => {
    const members = [member("22", 2, { opensAgoDays: 1 }), member("23", 2, { opensAgoDays: 5 })];
    for (const each of members) {
      each.chart = [
        {
          option: each.detail!.options[0]!,
          points: [{ timestamp: Math.floor((each.detail!.openedAt.getTime() + DAY / 4) / 1000), value: 40 }],
        },
      ];
    }
    group("Devcon 8 events", members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const [chart, ...more] = await screen.findAllByTestId("chart");
    expect(more).toHaveLength(0);
    expect(Number(chart!.getAttribute("data-start"))).toBe(Math.floor((NOW - 5 * DAY) / 1000));
    expect(chart!.getAttribute("data-series")).toBe(
      [...members[0]!.chart, ...members[1]!.chart].map(({ option }) => option.market).join(","),
    );
  });

  it("runs the chart to now while any member trades", async () => {
    const closed = member("24", 2, { closesInDays: -1, hasLiquidity: false });
    group("Devcon 8 events", [closed, member("25", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect((await screen.findByTestId("chart")).getAttribute("data-end")).toBe("now");
  });

  it("ends the chart at the latest close once no member trades", async () => {
    const resolved = member("42", 2, {
      closesInDays: -2,
      parent: {
        resolved: true,
        invalid: false,
        winningOutcomes: [0],
        payoutNumerators: [1n, 0n, 0n],
        payoutDenominator: 1n,
      },
    });
    const closed = member("26", 2, { closesInDays: -1, hasLiquidity: false });
    group("Devcon 8 events", [resolved, closed]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect((await screen.findByTestId("chart")).getAttribute("data-end")).toBe(String(Math.floor((NOW - DAY) / 1000)));
  });

  it("renders each selected child's numeric result without assigning it to another member", () => {
    const resolved = member("43", 2, {
      parent: {
        resolved: true,
        invalid: false,
        winningOutcomes: [1],
        payoutNumerators: [0n, 1n, 0n],
        payoutDenominator: 1n,
      },
    });
    resolved.children = {
      1: {
        deployed: true,
        market: resolved.detail!.options[1]!.market,
        resolved: true,
        invalid: false,
        finalValue: 42.5,
        payoutNumerators: [575n, 425n, 0n],
        payoutDenominator: 1000n,
      },
    };
    group("Devcon 8 events", [resolved, member("44", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const selected = within(block("43")).getByText("Event 43.1").closest("li")!;
    const unselected = within(block("43")).getByText("Event 43.0").closest("li")!;
    expect(within(selected).getAllByText("Result 42.5").length).toBeGreaterThan(0);
    expect(within(unselected).getByText("Not selected")).toBeTruthy();
    expect(within(block("44")).queryByText(/42\.5/)).toBeNull();
    expect(within(block("44")).queryByText("Not selected")).toBeNull();
  });
});

describe("the group page's totals", () => {
  const totals = () => screen.getByRole("region", { name: "Your trades" });
  const figure = (label: string) => within(totals()).getByText(label).nextElementSibling?.textContent;
  const stat = (label: string) => screen.getByText(`${label}:`).nextElementSibling?.textContent;

  it("adds each member's volume in sDAI at its own outcome count", () => {
    const members = [
      member("31", 5, { volume: 100n * WAD }),
      member("32", 10, { volume: 100n * WAD }),
      member("33", 4, { volume: 100n * WAD }),
    ];
    for (const each of members) each.stats.volumeOutcome = 200n * WAD;
    group("Devcon 8 events", members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(stat("Volume")).toBe("~55 sDAI");
    expect(stat("Notional volume")).toBe("~110 sDAI");
  });

  it("reads the connected wallet's ledger from its factory-derived executor", () => {
    group("Devcon 8 events", [member("45", 2, { ledger: { splitCost: WAD, balances: {} } })]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(useSessionLedger).toHaveBeenCalledWith("45", executorAddress(TRADE_FACTORY, OWNER));
    expect(figure("Put in")).toBe("~1 sDAI");
  });

  it("renders the negative sign on the trader's combined -5.33 sDAI P&L", () => {
    group("Devcon 8 events", [
      member("13", 27, { ledger: { splitCost: (435n * WAD) / 100n, balances: {} } }),
      member("14", 24, { ledger: { splitCost: (58n * WAD) / 100n, balances: {} } }),
      member("15", 24, { ledger: { splitCost: (40n * WAD) / 100n, balances: {} } }),
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(figure("P&L")).toBe("~-5.33 sDAI");
  });

  it("reads a resolved member's settlement for the connected owner", () => {
    const parent: ParentResolution = {
      resolved: true,
      invalid: false,
      winningOutcomes: [0],
      payoutNumerators: [1n, 0n, 0n],
      payoutDenominator: 1n,
    };
    const resolved = member("46", 2, { parent });
    resolved.settlement = settlementOf({
      account: OWNER,
      resolution: { parent, children: {} },
      splits: [{ transactionHash: "0xs", amount: 3n * WAD }],
      holdings: { parent: [7n * WAD, 0n, 0n], children: {} },
      redeems: [],
    });
    group("Devcon 8 events", [resolved]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(figure("Put in")).toBe("~3 sDAI");
    expect(figure("Positions")).toBe("~7 sDAI");
    expect(figure("P&L")).toBe("~+4 sDAI");
    expect(within(totals()).queryByLabelText("Loading")).toBeNull();
  });

  it("shows partial totals for zero-cost holdings waiting on a winning child", () => {
    const parent: ParentResolution = {
      resolved: true,
      invalid: false,
      winningOutcomes: [0],
      payoutNumerators: [1n, 0n, 0n],
      payoutDenominator: 1n,
    };
    const waiting = member("47", 2, { parent });
    waiting.children = { 0: { deployed: true, market: waiting.detail!.options[0]!.market, resolved: false } };
    waiting.settlement = settlementOf({
      account: OWNER,
      resolution: { parent, children: waiting.children },
      splits: [],
      holdings: { parent: [0n, 0n, 0n], children: { 0: [WAD, 0n, 0n] } },
      redeems: [],
    });
    group("Devcon 8 events", [waiting]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(figure("Positions")).toBe("~0 sDAI");
    expect(within(totals()).getByText(/Leaves out what could not be valued yet/)).toBeTruthy();
    expect(within(totals()).queryByText("You have not traded in this group.")).toBeNull();
  });

  it("values checksummed tokens off the ledger's lowercase balances, and follows a changed amount", () => {
    const holding = (up: bigint): SessionLedger => {
      const option = groupOption("34", 0);
      return { splitCost: WAD, balances: { [option.upToken!.toLowerCase()]: up } };
    };
    const one = member("34", 2, { ledger: holding(4n * WAD) });
    group("Devcon 8 events", [one]);
    const { rerender } = render(<GroupPage groupId="0xdeployer-devcon-8" />);

    // two options each cost the split's sDAI; 4 UP at 0.5 underlying, over 2 outcomes
    expect(figure("Put in")).toBe("~1 sDAI");
    expect(figure("Positions")).toBe("~1 sDAI");

    one.ledger = holding(8n * WAD);
    rerender(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(figure("Positions")).toBe("~2 sDAI");
    expect(figure("P&L")).toBe("~+1 sDAI");
  });

  it("says it could not read every question where a member's session is missing", () => {
    group("Devcon 8 events", [member("35", 2), { ...member("36", 2), detail: null }]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.getAllByText("Could not read every question of this group. Reload in a moment.")).toHaveLength(2);
    expect(screen.getByText("Could not load one of this group's questions. Try again in a moment.")).toBeTruthy();
    expect(screen.queryByText(/901/)).toBeNull();
  });

  it("asks a visitor with no wallet to connect one", () => {
    world.connected = false;
    group("Devcon 8 events", [member("37", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(within(totals()).getByText("Connect a wallet to see your trades.")).toBeTruthy();
  });
});

describe("the group page reads as one market (A1)", () => {
  it("shows one title, one chart and one list, and no group key, member index or deployer", async () => {
    const members = [member("13", 5), member("14", 10), member("15", 4)];
    for (const each of members) each.chart = [{ option: each.detail!.options[0]!, points: [] }];
    group("Devcon 8 events", members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent)).toEqual([
      "Devcon 8 events",
    ]);
    expect(await screen.findAllByTestId("chart")).toHaveLength(1);
    expect(events("13").length + events("14").length + events("15").length).toBe(19);
    const text = document.body.textContent!;
    for (const leak of ["devcon-8", "0xdeployer", OWNER, getAddress(OWNER), "Session 13", "Session 14", "Group "]) {
      expect(text).not.toContain(leak);
    }
    expect(text).not.toMatch(/session \d/i);
    expect(text).not.toMatch(/0x[0-9a-f]{4}…/i);
  });

  it("lists every member's events where members ask the same question", () => {
    const members = [member("13", 5), member("14", 4)];
    for (const each of members) each.detail!.question = "Which talks rate highest?";
    group("Devcon 8 events", members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const blocks = screen.getAllByRole("region", { name: "Which talks rate highest?" });
    expect(blocks.map((each) => each.querySelectorAll(":scope > ol > li").length)).toEqual([5, 4]);
  });

  it("charts and lists events that share a colour across members in distinct colours", async () => {
    const members = [member("13", 2), member("14", 2)];
    for (const each of members) each.chart = each.detail!.options.map((option) => ({ option, points: [] }));
    group("Devcon 8 events", members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const colors = (await screen.findByTestId("chart")).getAttribute("data-colors")!.split(",");
    expect(new Set(colors).size).toBe(4);
    const swatches = [...events("13"), ...events("14")].map(
      (row) => row.querySelector<HTMLElement>("h3 > span[aria-hidden]")!.style.backgroundColor,
    );
    expect(new Set(swatches).size).toBe(4);
  });

  it("loads saved estimates, as the session page does, before its option rows write any", () => {
    const rehydrate = vi.spyOn(useEstimateStore.persist, "rehydrate");
    group("Devcon 8 events", [member("13", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(rehydrate).toHaveBeenCalled();
    rehydrate.mockRestore();
  });

  it("names an untitled group by its event count and noun", () => {
    group("", [member("13", 5), member("14", 10)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("15 events");
  });

  it("orders each member by its own estimates, not across the group, whatever the decision prices", () => {
    group("Devcon 8 events", [
      estimated(member("13", 3, { prices: [0.5, 0.6, 0.7] }), [70, 80, 60]),
      estimated(member("14", 3, { prices: [0.1, 0.3, 0.2] }), [5, 20, 10]),
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const names = (id: string) => events(id).map((row) => within(row).getByText(/^Event /).textContent);
    expect(names("13")).toEqual(["Event 13.1", "Event 13.0", "Event 13.2"]);
    expect(names("14")).toEqual(["Event 14.1", "Event 14.2", "Event 14.0"]);
    expect(screen.queryByText("Leads this question")).toBeNull();
  });
});

describe("the group page with hostile text", () => {
  it("lets a long unbroken title wrap inside the column", () => {
    const title = "W".repeat(200);
    group(title, [member("38", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe(title);
    expect(heading.className).toMatch(/wrap-break-word/);
    expect(heading.className).toMatch(/min-w-0/);
  });

  it("shows No group found for a malformed id", () => {
    render(<GroupPage groupId={null} />);

    expect(screen.getByText("No group found")).toBeTruthy();
  });

  it("shows No group found where the indexer holds no such group", () => {
    vi.mocked(useSessionGroup).mockReturnValue({ data: null, isError: false } as never);
    render(<GroupPage groupId="0xdeployer-none" />);

    expect(screen.getByText("No group found")).toBeTruthy();
  });

  it("says the group could not be loaded where its read failed", () => {
    vi.mocked(useSessionGroup).mockReturnValue({ data: undefined, isError: true } as never);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.getByText("Could not load this group")).toBeTruthy();
  });
});

describe("the group page's one Predict (A3)", () => {
  const SDAI = getAddress("0xaf204776c7245bf4147c2612bf6e5972ee483701");
  /** A member on sDAI whose every event sits at 50 on the chart. */
  const priced = (id: string, outcomeCount: number) => {
    const each = member(id, outcomeCount);
    const detail = { ...each.detail!, collateralToken: SDAI };
    return {
      ...each,
      detail,
      chart: detail.options.map((option) => ({ option, points: [{ timestamp: Math.floor(NOW / 1000), value: 50 }] })),
    };
  };
  const card = () =>
    screen.getByText("Place your estimates").closest("section, div[class*='flex-wrap']") as HTMLElement;

  beforeEach(() => {
    const [a, b] = [priced("13", 3), priced("14", 2)];
    group("Devcon 8 events", [a, b]);
    useEstimateStore.setState({
      estimates: {
        [a.detail.parentMarket.toLowerCase()]: { [a.detail.options[0]!.market.toLowerCase()]: 70 },
        [b.detail.parentMarket.toLowerCase()]: { [b.detail.options[1]!.market.toLowerCase()]: 20 },
      },
    });
  });

  it("predicts every member's estimates at once", () => {
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(within(card()).getByRole("button", { name: "Predict 2 estimates" })).toBeEnabled();
  });

  it("rides the pinning dock while Predict is live, and stays in the page while it is greyed out", () => {
    const { unmount } = render(<GroupPage groupId="0xdeployer-devcon-8" />);
    const dock = () => screen.getByText("Place your estimates").closest("[data-predict-dock]");
    expect(dock()).toHaveClass("group-predict-dock");
    unmount();

    vi.mocked(useIndexerBehind).mockReturnValue(true);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(dock()).toBeNull();
  });

  it("greys Predict out while the indexer trails the chain", () => {
    vi.mocked(useIndexerBehind).mockReturnValue(true);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(within(card()).getByRole("button", { name: "Predict 2 estimates" })).toBeDisabled();
    expect(within(card()).getByText(/catch up with the chain/)).toBeInTheDocument();
  });

  it("asks for a wallet before predicting", () => {
    world.connected = false;
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(within(card()).getByRole("button", { name: "Predict 2 estimates" })).toBeDisabled();
    expect(within(card()).getByText("Connect a wallet to predict.")).toBeInTheDocument();
  });

  describe("with a grouped run stored for this wallet", () => {
    const flowId = predictGroupFlowId("0xdeployer-devcon-8", OWNER);
    beforeEach(() => {
      writeJournal(predictRunStore(), flowId, {
        request: { shares: [WAD, WAD] } as unknown as GroupRequest,
        members: [],
        entries: { "13": { state: "pending" }, "14": { state: "pending" } },
      });
      ownership.heldElsewhere = false;
    });
    afterEach(() => predictRunStore().clear(flowId));

    it("offers Resume in place of a new Predict", async () => {
      render(<GroupPage groupId="0xdeployer-devcon-8" />);
      await waitFor(() => expect(within(card()).getByRole("button", { name: "Resume" })).toBeEnabled());
      expect(within(card()).queryByRole("button", { name: /^Predict/ })).not.toBeInTheDocument();
      expect(within(card()).getByText(/A grouped prediction did not finish/)).toBeInTheDocument();
    });

    it("greys Resume out while another tab drives the run, and says so", async () => {
      ownership.heldElsewhere = true;
      render(<GroupPage groupId="0xdeployer-devcon-8" />);
      await waitFor(() => expect(within(card()).getByText(/running in another tab/)).toBeInTheDocument());
      expect(within(card()).getByRole("button", { name: "Resume" })).toBeDisabled();
    });
  });

  it("names no group key or session id", () => {
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(card().textContent).not.toMatch(/0xdeployer|devcon-8|\b1[34]\b/);
  });
});

describe("the group page's banner", () => {
  it("keeps the gradient to a band where no member has a hero image", () => {
    group("Devcon 8 events", [member("13", 2), member("14", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(screen.getByTestId("group-banner")).toHaveClass("h-2");
  });

  it("shows the first member's hero image at full height", () => {
    const [a, b] = [member("13", 2), member("14", 2)];
    group("Devcon 8 events", [a, { ...b, detail: { ...b.detail!, heroUri: "https://example.org/hero.png" } }]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(screen.getByTestId("group-banner")).toHaveClass("h-45");
    expect(screen.getByTestId("group-banner").style.backgroundImage).toContain("hero.png");
  });

  it("keeps the gradient when the image check refuses the hero image", () => {
    const [a, b] = [member("13", 2), member("14", 2)];
    group("Devcon 8 events", [a, { ...b, detail: { ...b.detail!, heroUri: "https://example.org/unchecked.png" } }]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);
    expect(screen.getByTestId("group-banner")).toHaveClass("h-2");
    expect(screen.getByTestId("group-banner").style.backgroundImage).toContain("linear-gradient");
  });
});

describe("the group page's header card", () => {
  const header = () => screen.getByRole("heading", { level: 1 }).closest("header")!;

  it("says the members' shared description once and each question with what is its own", () => {
    const [a, b] = [member("13", 2), member("14", 2)];
    a.detail!.description = "Every talk, priced by the crowd. Covers day one.";
    b.detail!.description = "Every talk, priced by the crowd. Covers day two.";
    group("Devcon 8 events", [a, b]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(within(header()).getAllByText("Every talk, priced by the crowd.")).toHaveLength(1);
    expect(
      within(header()).getByRole("listitem", {
        name: (_, element) => (element.textContent ?? "").includes(questionOf("13")),
      }),
    ).toBeTruthy();
    expect(within(header()).getByText("Covers day one.")).toBeTruthy();
    expect(within(header()).getByText("Covers day two.")).toBeTruthy();
  });

  it("names a question the members share once", () => {
    const members = [member("13", 2), member("14", 2)];
    for (const each of members) each.detail!.question = "Which talks rate highest?";
    group("Devcon 8 events", members);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(within(header()).getAllByText("Which talks rate highest?")).toHaveLength(1);
  });

  it("keeps the visitor's trades out of the card, under Predict", () => {
    group("Devcon 8 events", [member("13", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const trades = screen.getByRole("region", { name: "Your trades" });
    expect(header().contains(trades)).toBe(false);
    const predict = screen.getByText("Place your estimates");
    expect(predict.compareDocumentPosition(trades) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("the group page's rows", () => {
  it("shows the decision price in the open panel under a label, not in the collapsed row", () => {
    group("Devcon 8 events", [estimated(member("13", 2, { prices: [0.25, 0.75] }), [10, 90])]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const [top] = events("13");
    const toggle = top!.querySelector("button[aria-expanded]")!;
    expect(toggle.textContent).not.toContain("Leads this question");
    expect(toggle.textContent).not.toMatch(/0\.7500|sDAI|Decision price/);
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(within(panel).getByText("Decision price")).toBeTruthy();
    expect(within(panel).getByTestId("decision-price").textContent).toBe("0.7500 sDAI");
  });
});

describe("the group page's links and figures from the session page", () => {
  it("links each question to its own session page, where its trade wallet and liquidity live", () => {
    const one = member("13", 2);
    const two = member("14", 2);
    group("Devcon 8 events", [one, two]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const each of [one, two]) {
      const link = within(block(each.detail!.id)).getByRole("link", { name: "Trade wallet & liquidity" });
      expect(link.getAttribute("href")).toBe(`/market/${each.detail!.parentMarket}`);
    }
  });

  it("shows an event's P&L in its row once the member has settled and the visitor traded it", () => {
    const parent: ParentResolution = {
      resolved: true,
      invalid: false,
      winningOutcomes: [0],
      payoutNumerators: [1n, 0n, 0n],
      payoutDenominator: 1n,
    };
    const resolved = member("46", 2, { parent });
    resolved.settlement = settlementOf({
      account: OWNER,
      resolution: { parent, children: {} },
      splits: [{ transactionHash: "0xs", amount: 3n * WAD }],
      holdings: { parent: [7n * WAD, 0n, 0n], children: {} },
      redeems: [],
    });
    group("Devcon 8 events", [resolved, member("13", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const row of events("46")) expect(row.textContent).toContain("→");
    for (const row of events("13")) expect(row.textContent).not.toContain("→");
  });

  it("shows the take-part line above the events, and the CSV upload under them", () => {
    group("Devcon 8 events", [member("13", 2), member("14", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const heading = screen.getByRole("heading", { name: "Participate" });
    const upload = screen.getByRole("button", { name: "Upload estimates (CSV)" });
    const firstRow = events("13")[0]!;
    expect(heading.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(firstRow.compareDocumentPosition(upload) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

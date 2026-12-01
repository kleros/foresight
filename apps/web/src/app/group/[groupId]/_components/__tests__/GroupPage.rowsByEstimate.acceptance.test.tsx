import type { ReactNode } from "react";

import { render, screen, within } from "@testing-library/react";
import { getAddress, type Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices, type ParentPrice } from "@/features/liquidity/api/getParentPrices";
import type { SessionPools } from "@/features/liquidity/types";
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

import { GroupPage } from "../GroupPage";
import type { Settlement } from "../settlement";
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

const PAGE = "0xdeployer-devcon-8";
const names = (id: string) => events(id).map((row) => within(row).getByText(/^Event /).textContent);

describe("group rows by market estimate (2026-12-01-foresight-group-rows-by-estimate)", () => {
  it("A1 no row on the group page shows Leads this question", () => {
    const open = estimated(member("13", 3, { prices: [0.2, 0.7, 0.1] }), [30, 90, 10]);
    const resolved = estimated(
      member("14", 2, {
        prices: [0.8, 0.2],
        parent: { resolved: true, invalid: false, winningOutcomes: [0], payoutNumerators: [1n, 0n, 0n], payoutDenominator: 1n },
      }),
      [85, 15],
    );
    group("Devcon 8 events", [open, resolved, member("15", 2, { prices: [0.4, 0.6] })]);
    render(<GroupPage groupId={PAGE} />);

    expect(events("13")).toHaveLength(3);
    for (const row of [...events("13"), ...events("14"), ...events("15")]) {
      expect(row.textContent).not.toMatch(/Leads this question/i);
    }
    expect(screen.queryByText(/Leads this question/i)).toBeNull();
  });

  it("A2 each question's rows go highest market estimate first, unestimated options after in outcome order", () => {
    // decision prices run against the estimates, so price order cannot pass for estimate order
    const ranked = estimated(member("13", 3, { prices: [0.6, 0.1, 0.9] }), [70, 80, 60]);
    const unestimated = member("14", 3, { prices: [0.1, 0.5, 0.9] });
    const partial = estimated(member("15", 4, { prices: [0.9, 0.1, 0.8, 0.2] }), [undefined, 30, undefined, 50]);
    group("Devcon 8 events", [ranked, unestimated, partial]);
    render(<GroupPage groupId={PAGE} />);

    expect(names("13")).toEqual(["Event 13.1", "Event 13.0", "Event 13.2"]);
    expect(names("14")).toEqual(["Event 14.0", "Event 14.1", "Event 14.2"]);
    expect(names("15")).toEqual(["Event 15.3", "Event 15.1", "Event 15.0", "Event 15.2"]);
  });

  it("A3 each question is ordered by its own estimates only", () => {
    group("Devcon 8 events", [
      estimated(member("13", 3, { prices: [0.5, 0.6, 0.7] }), [70, 80, 60]),
      estimated(member("14", 3, { prices: [0.9, 0.1, 0.5] }), [5, 20, 10]),
    ]);
    render(<GroupPage groupId={PAGE} />);

    expect(names("13")).toEqual(["Event 13.1", "Event 13.0", "Event 13.2"]);
    expect(names("14")).toEqual(["Event 14.1", "Event 14.2", "Event 14.0"]);
  });

  it("A4 the decision price stays in the open panel under its label, not in the collapsed row", () => {
    group("Devcon 8 events", [estimated(member("13", 2, { prices: [0.25, 0.75] }), [10, 90])]);
    render(<GroupPage groupId={PAGE} />);

    const expected: Record<string, string> = { "Event 13.0": "0.2500 sDAI", "Event 13.1": "0.7500 sDAI" };
    const rows = events("13");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const name = within(row).getByText(/^Event /).textContent!;
      const toggle = row.querySelector("button[aria-expanded]")!;
      expect(toggle).toBeTruthy();
      expect(toggle.textContent).not.toMatch(/\d\.\d{4}|sDAI|Decision price/);
      const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!;
      expect(panel).toBeTruthy();
      expect(toggle.contains(panel)).toBe(false);
      const label = within(panel).getByText("Decision price");
      const price = within(panel).getByTestId("decision-price");
      expect(price.textContent).toBe(expected[name]);
      expect(label.compareDocumentPosition(price) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      for (const each of within(row).getAllByTestId("decision-price")) expect(panel.contains(each)).toBe(true);
    }
  });
});

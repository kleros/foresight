import type { ReactNode } from "react";

import { cleanup, render, screen, within } from "@testing-library/react";
import fc from "fast-check";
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
import { useSessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import type { SessionChartData, SessionDetail, SessionPool, SessionStats } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import type { ParentResolution } from "@/types/sessionResolution";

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
const OWNER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const questionOf = (id: string) => `Which talks on stage ${id} rate highest?`;

type Status = "trading" | "closed" | "resolved";

interface Member {
  detail: SessionDetail;
  stats: SessionStats;
  pools: { data: SessionPools; isError: boolean };
  prices: ParentPrice[];
  parent: ParentResolution;
}

const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n],
  payoutDenominator: 1n,
};

const world: { group: SessionGroup; members: Member[] } = { group: { id: "g", title: "", members: [] }, members: [] };

/** A member in `status`, whose rows hold the given liquidity and decision prices, by outcome index. */
function member(
  id: string,
  status: Status,
  rows: readonly { liquidity: bigint; price: number | null }[],
): Member {
  const base = groupSession(id, rows.length, {
    openedAt: new Date(NOW - 3 * DAY),
    closesAt: new Date(NOW + (status === "trading" ? 3 : -1) * DAY),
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
    deployedChildCount: rows.length,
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
  const live = status === "trading";
  return {
    detail,
    stats: { traders: 1, volumeUnderlying: 0n, volumeOutcome: 0n, pools },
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
          up: live
            ? { status: "live", sqrtPriceX96: 1n, liquidity: 1n, tickSpacing: 60 }
            : { status: "empty", sqrtPriceX96: 1n, tickSpacing: 60 },
          down: { status: "missing" },
        })),
      },
      isError: false,
    },
    prices: rows.map(({ liquidity, price }, outcomeIndex) => ({ outcomeIndex, price, liquidity })),
    parent: status === "resolved" ? RESOLVED : { resolved: false },
  };
}

function group(members: Member[]) {
  world.members = members;
  world.group = {
    id: "0xdeployer-devcon-8",
    title: "Devcon 8 events",
    members: members.map((each) => ({ id: each.detail.id, parentMarket: each.detail.parentMarket })),
  };
}

const of = (parentMarket: string | undefined) =>
  world.members.find((each) => each.detail.parentMarket.toLowerCase() === parentMarket?.toLowerCase());
const byId = (id: string | undefined) => world.members.find((each) => each.detail.id === id);
const ok = <T,>(data: T | undefined) => ({ data, isError: false, isPending: data === undefined });
const NO_CHART: SessionChartData = [];
const NO_CHILDREN = {};
const EMPTY_LEDGER = { splitCost: 0n, balances: {} };

beforeEach(() => {
  vi.mocked(useIndexerBehind).mockReturnValue(false);
  vi.mocked(useAccount).mockImplementation(() => ({ address: OWNER }) as never);
  vi.mocked(useSessionGroup).mockImplementation(() => ok(world.group) as never);
  vi.mocked(useSession).mockImplementation((parentMarket) => ok(of(parentMarket)?.detail) as never);
  vi.mocked(useSessionStats).mockImplementation((id) => ok(byId(id)?.stats) as never);
  vi.mocked(useSessionChart).mockImplementation(() => ok(NO_CHART) as never);
  vi.mocked(useLiquidityPools).mockImplementation(
    (markets) => (of(markets?.parentMarket)?.pools ?? ok(undefined)) as never,
  );
  vi.mocked(useParentPrices).mockImplementation((session) => ok(of(session?.parentMarket)?.prices) as never);
  vi.mocked(useSessionResolution).mockImplementation(
    (read) => ({ parent: byId(String(read?.sessionId))?.parent, children: NO_CHILDREN, recheckParent: undefined }) as never,
  );
  vi.mocked(useSessionLedger).mockImplementation(() => ok(EMPTY_LEDGER) as never);
  vi.mocked(useSettlement).mockImplementation(() => ok(undefined) as never);
});

const block = (id: string) => screen.getByRole("region", { name: questionOf(id) });
const events = (id: string) => [...block(id).querySelectorAll<HTMLElement>(":scope > ol > li")];
const show = () => render(<GroupPage groupId="0xdeployer-devcon-8" />);
const rowOf = (id: string, outcomeIndex: number) => {
  const row = events(id).find((each) => within(each).queryByText(`Event ${id}.${outcomeIndex}`));
  if (!row) throw new Error(`no row for Event ${id}.${outcomeIndex}`);
  return row;
};
const MIXED = () => [
  member("63", "trading", [
    { liquidity: WAD, price: 0.5 },
    { liquidity: 0n, price: 0.5 },
  ]),
  member("64", "closed", [
    { liquidity: WAD, price: 0.5 },
    { liquidity: 0n, price: null },
  ]),
  member("65", "resolved", [
    { liquidity: WAD, price: 0.5 },
    { liquidity: 0n, price: 0.2 },
  ]),
];

describe("A1: a resolved member's rows show neither No liquidity nor Not trading", () => {
  it("A1: a resolved member with zero liquidity on every row shows no flag", () => {
    group([
      member("60", "resolved", [
        { liquidity: 0n, price: 0.8 },
        { liquidity: 0n, price: 0.1 },
      ]),
    ]);
    show();

    expect(screen.getAllByText("Resolved").length).toBeGreaterThan(0);
    const rows = events("60");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(within(row).queryByText("No liquidity")).toBeNull();
      expect(within(row).queryByText("Not trading")).toBeNull();
    }
  });

  it("A1: a resolved member shows no flag on rows with or without liquidity, priced or not", () => {
    group([
      member("61", "resolved", [
        { liquidity: 0n, price: null },
        { liquidity: WAD, price: 0.4 },
        { liquidity: 0n, price: 0.3 },
        { liquidity: WAD, price: null },
      ]),
    ]);
    show();

    const rows = events("61");
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(within(row).queryByText("No liquidity")).toBeNull();
      expect(within(row).queryByText("Not trading")).toBeNull();
    }
  });

  it("A1: a resolved member in a group a trading member keeps open shows no flag on its zero-liquidity row", () => {
    group(MIXED());
    show();

    const row = rowOf("65", 1);
    expect(within(row).queryByText("No liquidity")).toBeNull();
    expect(within(row).queryByText("Not trading")).toBeNull();
  });
});

describe("A2: a closed, unresolved member's illiquid row shows No liquidity and not Not trading", () => {
  it("A2: a closed, unresolved member with zero liquidity shows No liquidity only", () => {
    group([
      member("62", "closed", [
        { liquidity: 0n, price: 0.6 },
        { liquidity: 0n, price: null },
      ]),
    ]);
    show();

    expect(screen.getAllByText("Closed").length).toBeGreaterThan(0);
    const rows = events("62");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(within(row).getByText("No liquidity")).toBeTruthy();
      expect(within(row).queryByText("Not trading")).toBeNull();
    }
  });

  it("A2: a closed, unresolved member in a group a trading member keeps open shows No liquidity only", () => {
    group(MIXED());
    show();

    const row = rowOf("64", 1);
    expect(within(row).getByText("No liquidity")).toBeTruthy();
    expect(within(row).queryByText("Not trading")).toBeNull();
  });
});

describe("A3: no group row shows Not trading, whatever its member's status", () => {
  it("A3: trading, closed and resolved members on one page show no Not trading pill", () => {
    group(MIXED());
    show();

    for (const id of ["63", "64", "65"]) {
      const rows = events(id);
      expect(rows).toHaveLength(2);
      for (const row of rows) expect(within(row).queryByText("Not trading")).toBeNull();
    }
  });

  it("A1, A2, A3: holds for generated groups of members over the three statuses", () => {
    const row = fc.record({
      liquidity: fc.constantFrom(0n, 1n, WAD),
      price: fc.option(fc.double({ min: 0.01, max: 0.99, noNaN: true }), { nil: null }),
    });
    const spec = fc.record({
      status: fc.constantFrom<Status>("trading", "closed", "resolved"),
      rows: fc.array(row, { minLength: 2, maxLength: 3 }),
    });
    fc.assert(
      fc.property(fc.array(spec, { minLength: 1, maxLength: 3 }), (specs) => {
        cleanup();
        const ids = specs.map((_, index) => String(66 + index));
        group(specs.map(({ status, rows }, index) => member(ids[index] ?? "", status, rows)));
        show();

        specs.forEach(({ status, rows }, index) => {
          const id = ids[index];
          if (id === undefined) return;
          expect(events(id)).toHaveLength(rows.length);
          rows.forEach(({ liquidity }, outcomeIndex) => {
            const shown = rowOf(id, outcomeIndex);
            expect(within(shown).queryByText("Not trading")).toBeNull();
            if (status === "resolved") expect(within(shown).queryByText("No liquidity")).toBeNull();
            if (status === "closed" && liquidity === 0n) expect(within(shown).getByText("No liquidity")).toBeTruthy();
          });
        });
      }),
      { numRuns: 16, seed: 20261203, endOnFailure: true },
    );
  });
});

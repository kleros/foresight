import type { ReactNode } from "react";

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAddress, type Address } from "viem";
import { gnosis } from "viem/chains";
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

import { GroupPage } from "../GroupPage";
import type { GroupPlaced } from "../groupPredict";
import type { Settlement } from "../settlement";
import { useSettlement } from "../useSettlement";

vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: gnosis,
}));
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
// a visitor not yet subscribed, so the popup offers the sign-in
vi.mock("@kleros/kleros-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kleros/kleros-app")>()),
  useAtlasProvider: () => ({ userExists: false, isVerified: false, isSigningIn: false, authoriseUser: vi.fn() }),
}));
const landed = vi.hoisted(() => ({
  placed: undefined as unknown,
}));
// the run lands at once: it reports what it placed, then its popup is closed
vi.mock("../GroupPredictRunner", () => ({
  GroupPredictRunner: ({ onPlaced, onClose }: { onPlaced: (placed: unknown) => void; onClose: () => void }) => (
    <button
      type="button"
      onClick={() => {
        onPlaced(landed.placed);
        onClose();
      }}
    >
      Land the group prediction
    </button>
  ),
}));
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
const questionOf = (id: string) => `Which talks on stage ${id} rate highest?`;
const OWNER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const TRADE_FACTORY = "0xfac7000000000000000000000000000000000002" as Address;
const DAY = 86_400_000;
const NOW = Date.now();

interface Member {
  detail: SessionDetail;
  stats: SessionStats;
  pools: { data: SessionPools | undefined; isError: boolean };
  prices: ParentPrice[];
  parent: ParentResolution | Error;
  children: SessionResolution["children"];
  chart: SessionChartData;
  ledger: SessionLedger;
  settlement?: Settlement;
}

const world: { group: SessionGroup; members: Map<string, Member> } = {
  group: { id: "g", title: "", members: [] },
  members: new Map(),
};

function member(id: string, outcomeCount: number, parent: ParentResolution = { resolved: false } as never): Member {
  const base = groupSession(id, outcomeCount, {
    openedAt: new Date(NOW - 3 * DAY),
    closesAt: new Date(NOW + 3 * DAY),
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
          up: { status: "live", sqrtPriceX96: 1n, liquidity: 1n, tickSpacing: 60 },
          down: { status: "missing" },
        })),
      },
      isError: false,
    },
    prices: options.map((_, outcomeIndex) => ({ outcomeIndex, price: 1 / outcomeCount, liquidity: WAD })),
    parent,
    children: {},
    chart: [],
    ledger: { splitCost: 0n, balances: {} },
  };
}

function group(title: string, members: Member[]) {
  world.group = {
    id: "0xdeployer-devcon-8",
    title,
    members: members.map((each) => ({ id: each.detail.id, parentMarket: each.detail.parentMarket })),
  };
  world.members = new Map(members.map((each) => [each.detail.parentMarket.toLowerCase(), each]));
}

const of = (parentMarket: string | undefined) =>
  parentMarket ? world.members.get(parentMarket.toLowerCase()) : undefined;
const byId = (id: string | undefined) => [...world.members.values()].find((each) => each.detail.id === id);
const ok = <T,>(data: T | undefined) => ({ data, isError: false, isPending: data === undefined });

beforeEach(() => {
  vi.mocked(useIndexerBehind).mockReturnValue(false);
  vi.mocked(useAccount).mockImplementation(() => ({ address: OWNER, chainId: 100 }) as never);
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
        parent: byId(String(read?.sessionId))?.parent,
        children: byId(String(read?.sessionId))?.children,
        recheckParent: undefined,
      }) as never,
  );
  vi.mocked(useSessionLedger).mockImplementation(
    (id, executor) => ok(executor === executorAddress(TRADE_FACTORY, OWNER) ? byId(id)?.ledger : undefined) as never,
  );
  vi.mocked(useSettlement).mockImplementation(() => ok(undefined) as never);
});

const SDAI = getAddress("0xaf204776c7245bf4147c2612bf6e5972ee483701");
/** A member on sDAI whose every event sits at 50 on the chart. */
const priced = (id: string, outcomeCount: number): Member => {
  const each = member(id, outcomeCount);
  each.detail = { ...each.detail, collateralToken: SDAI };
  each.chart = each.detail.options.map((option) => ({
    option,
    points: [{ timestamp: Math.floor(NOW / 1000), value: 50 }],
  }));
  return each;
};

describe("a group prediction that lands", () => {
  it("A4 opens the success popup, with sign-in to be notified, as on the session page", async () => {
    const [a, b] = [priced("13", 3), priced("14", 2)];
    group("Devcon 8 events", [a, b]);
    useEstimateStore.setState({
      estimates: {
        [a.detail.parentMarket.toLowerCase()]: { [a.detail.options[0]!.market.toLowerCase()]: 70 },
        [b.detail.parentMarket.toLowerCase()]: { [b.detail.options[1]!.market.toLowerCase()]: 20 },
      },
    });
    landed.placed = {
      sessions: 2,
      idle: 0,
      estimates: 2,
      amount: 10n * WAD,
      collateral: { symbol: "sDAI", decimals: 18 },
    } satisfies GroupPlaced;
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(screen.queryByRole("dialog", { name: "Prediction successful" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Predict 2 estimates" }));
    await userEvent.click(await screen.findByRole("button", { name: "Land the group prediction" }));

    const popup = await screen.findByRole("dialog", { name: "Prediction successful" });
    expect(within(popup).getByRole("heading", { name: "Get an email when the market resolves" })).toBeInTheDocument();
    expect(within(popup).getByRole("button", { name: "Sign in to subscribe" })).toBeInTheDocument();
  });
});

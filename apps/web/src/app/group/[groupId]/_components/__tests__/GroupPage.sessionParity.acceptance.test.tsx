import type { ReactNode } from "react";

import { render, screen, within } from "@testing-library/react";
import { getAddress, type Address } from "viem";
import { gnosis } from "viem/chains";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices, type ParentPrice } from "@/features/liquidity/api/getParentPrices";
import type { SessionPools } from "@/features/liquidity/types";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { pnlSentence } from "@/features/resolution/components/PnlFigure";
import { realisedPnl, type RealisedPnlInput } from "@/features/resolution/utils/realisedPnl";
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
import { settlementOf, type Settlement } from "../settlement";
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
  vi.mocked(useAccount).mockImplementation(() => ({ address: OWNER }) as never);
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
  vi.mocked(useSettlement).mockImplementation(
    (owner, session) => ok(owner === OWNER ? byId(String(session?.sessionId))?.settlement : undefined) as never,
  );
});

const block = (id: string) => screen.getByRole("region", { name: questionOf(id) });
const events = (id: string) => [...block(id).querySelectorAll<HTMLElement>(":scope > ol > li")];
/** The row's always-visible title row, which on the session page's option card carries the P&L. */
const titleOf = (row: HTMLElement) => row.querySelector<HTMLElement>("button[aria-expanded]")!;
const outcomeOf = (row: HTMLElement) => Number(within(row).getByText(/^Event /).textContent!.split(".").pop());

describe("the group page matches the session page", () => {
  it("A1 shows the visitor's P&L for each event in the row itself, as the session page's option card does", () => {
    const parent: ParentResolution = {
      resolved: true,
      invalid: false,
      winningOutcomes: [0],
      payoutNumerators: [1n, 0n, 0n],
      payoutDenominator: 1n,
    };
    const resolved = member("46", 2, parent);
    const input: RealisedPnlInput = {
      account: OWNER,
      resolution: { parent, children: {} },
      splits: [{ transactionHash: "0xs", amount: 3n * WAD }],
      holdings: { parent: [7n * WAD, 0n, 0n], children: {} },
      redeems: [],
    };
    resolved.settlement = settlementOf(input);
    const expected = realisedPnl(input);
    group("Devcon 8 events", [resolved, member("13", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const rows = events("46");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const figures = expected.options[outcomeOf(row)];
      expect(figures?.status).toBe("settled");
      if (figures?.status !== "settled") continue;
      expect(within(titleOf(row)).getByText(pnlSentence(figures))).toBeTruthy();
    }
    // the split's cost lands on both events; the winner got 7 back, the loser nothing
    const winner = rows.find((row) => outcomeOf(row) === 0)!;
    const loser = rows.find((row) => outcomeOf(row) === 1)!;
    expect(titleOf(winner)).toHaveTextContent("1.50 sDAI→7.00 sDAI+5.50 sDAI");
    expect(titleOf(loser)).toHaveTextContent("1.50 sDAI→0.00 sDAI-1.50 sDAI");
    // a member not settled, or not traded, shows no P&L
    for (const row of events("13")) {
      expect(row.textContent).not.toMatch(/Put in |→/);
    }
  });

  it("A3 has an Advanced line linking each question's markets on Seer on Gnosis, named by the question", () => {
    const one = member("13", 2);
    const two = member("14", 2);
    group("Devcon 8 events", [one, two]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const label = screen.getByText(/^Advanced\b/);
    let line: HTMLElement = label;
    while (line.parentElement && line.querySelectorAll("a[href]").length < 2) line = line.parentElement;
    expect(line).not.toBe(document.body);
    for (const id of ["13", "14"]) expect(block(id).contains(line)).toBe(false);

    const links = within(line).getAllByRole("link");
    for (const each of [one, two]) {
      const url = `https://app.seer.pm/markets/${gnosis.id}/${each.detail.parentMarket}`.toLowerCase();
      const link = links.find((anchor) => anchor.getAttribute("href")?.toLowerCase() === url);
      expect(link, `a link to ${url}`).toBeTruthy();
      expect(link!.textContent).toContain(each.detail.question);
    }
    expect(gnosis.id).toBe(100);
  });

  it("A5 shows the take-part line above the events, as on the session page", () => {
    group("Devcon 8 events", [member("13", 2), member("14", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const line = screen.getByText(
      "Set an estimate for each of the events you want to predict. One amount backs all of them.",
    );
    for (const row of [...events("13"), ...events("14")]) {
      expect(line.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("A6 links each question to its own session page, where its trade wallet and liquidity live", () => {
    const one = member("13", 2);
    const two = member("14", 2);
    group("Devcon 8 events", [one, two]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const [mine, other] of [
      [one, two],
      [two, one],
    ] as const) {
      const hrefs = within(block(mine.detail.id))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")?.toLowerCase());
      expect(hrefs).toContain(`/market/${mine.detail.parentMarket.toLowerCase()}`);
      expect(hrefs).not.toContain(`/market/${other.detail.parentMarket.toLowerCase()}`);
    }
  });
});

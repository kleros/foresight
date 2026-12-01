import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAddress, type Address } from "viem";
import { gnosis } from "viem/chains";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices, type ParentPrice } from "@/features/liquidity/api/getParentPrices";
import type { SessionPools } from "@/features/liquidity/types";
import type { GroupMember, GroupRequest } from "@/features/predict/flow/group";
import type { GroupPredictDriver, GroupPredictProgress } from "@/features/predict/run/groupDriver";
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
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { executorAddress } from "@/lib/trade-executor/executor";

import type { ParentResolution, SessionResolution } from "@/types/sessionResolution";

import { GroupPage } from "../GroupPage";
import { useSettlement } from "../useSettlement";

/** Acceptance A1-A3 of issue 2026-11-29-foresight-session-groups-7-one-market. */

vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: gnosis,
  DEFAULT_CHAIN_ID: 100,
}));
vi.mock("@kleros/kleros-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kleros/kleros-app")>()),
  useAtlasProvider: () => ({ userExists: true, isVerified: true, isSigningIn: false, authoriseUser: vi.fn() }),
}));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
const VISITOR_WALLET = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1";
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useAccount: vi.fn(),
  useChainId: () => 100,
  useConnection: () => ({ address: VISITOR_WALLET, chainId: 100, isConnected: true }),
}));
vi.mock("@/lib/web3/wagmi", () => ({ wagmiConfig: {} }));
vi.mock("@/lib/swap/lens", () => ({ createLensQuoter: () => ({}), createLensExactInputQuoter: () => ({}) }));
vi.mock("@/features/predict/run/reader", () => ({ createPredictReader: () => ({}) }));
vi.mock("@/features/trade-executor/api/getExecutor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/trade-executor/api/getExecutor")>()),
  useExecutor: () => ({ data: { predicted: "0x00000000000000000000000000000000000e0ec0", deployed: true } }),
}));
vi.mock("@/features/trade-executor/api/getFunds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/trade-executor/api/getFunds")>()),
  useFunds: (holder: Address | undefined, token: Address | undefined) =>
    holder
      ? {
          data: {
            native: 0n,
            token: token ? (holder.toLowerCase() === VISITOR_WALLET ? 100n * 10n ** 18n : 0n) : null,
          },
          isPending: false,
        }
      : { data: undefined, isPending: true },
}));
vi.mock("@/features/predict/api/getSavingsRate", () => ({
  useSavingsRate: (sDai: Address | undefined) =>
    sDai ? { data: (5n * 10n ** 18n) / 4n, isPending: false } : { data: undefined, isPending: true },
}));
vi.mock("@/app/market/[parentMarket]/_components/useHasPredicted", () => ({ useHasPredicted: () => true }));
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
vi.mock("@/features/sessions/components/SessionChart", () => ({
  SessionChart: ({ data }: { data: SessionChartData }) => (
    <div data-testid="chart" data-series={data.map(({ option }) => option.market).join(",")} />
  ),
}));

/** The group run, at its seam: each build is recorded, and its progress is what the test sets. */
interface Built {
  args: {
    groupId: string;
    members: () => readonly GroupMember[];
    request: () => GroupRequest;
    ownership?: unknown;
    maySend?: unknown;
  };
  calls: string[];
  progress: GroupPredictProgress;
  listeners: Set<() => void>;
}
const runs = vi.hoisted(() => ({ built: [] as unknown[] }));
vi.mock("@/features/predict/run/groupDriver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/predict/run/groupDriver")>()),
  createGroupPredictRun: (args: Built["args"]) => {
    const record: Built = { args, calls: [], progress: { stage: "idle", subRuns: [] }, listeners: new Set() };
    runs.built.push(record);
    const call = (name: string) => () => void record.calls.push(name);
    return {
      start: call("start"),
      confirm: call("confirm"),
      recover: call("recover"),
      resume: call("resume"),
      retry: call("retry"),
      reset: call("reset"),
      dispose: call("dispose"),
      getProgress: () => record.progress,
      subscribe: (listener: () => void) => {
        record.listeners.add(listener);
        return () => record.listeners.delete(listener);
      },
    } satisfies GroupPredictDriver;
  },
}));
const built = () => runs.built as Built[];
const live = () => built().filter((each) => !each.calls.includes("dispose"));

const WAD = 10n ** 18n;
const NOW = Date.now();
const DAY = 86_400_000;
const SDAI = getAddress("0xaf204776c7245bf4147c2612bf6e5972ee483701");
const TRADE_FACTORY = "0xfac7000000000000000000000000000000000002" as Address;
/** The visitor's wallet; the group's deployer is another address, so a leak of it can be told from the wallet. */
const VISITOR = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const DEPLOYER = getAddress("0x9c1d3e5f7a9b2c4d6e8f0a1b3c5d7e9f1a2b3c4d");
const GROUP_KEY = "harbour-fest-q7";
const GROUP_ID = `${DEPLOYER.toLowerCase()}-${GROUP_KEY}`;
const TITLE = "Harbour Film Festival";

interface Member {
  detail: SessionDetail;
  stats: SessionStats;
  pools: { data: SessionPools | undefined; isError: boolean };
  prices: ParentPrice[];
  parent: ParentResolution;
  children: SessionResolution["children"];
  chart: SessionChartData;
  ledger: SessionLedger;
}

const world: { group: SessionGroup; members: Member[] } = { group: { id: "", title: "", members: [] }, members: [] };

/** A member whose session id appears nowhere in its copy, so the page printing it is visible. */
function member(id: string, question: string, names: string[], prices: number[], estimates?: number[]): Member {
  const base = groupSession(id, names.length, {
    openedAt: new Date(NOW - 3 * DAY),
    closesAt: new Date(NOW + 3 * DAY),
  });
  const options = base.options.map((option, index) => ({
    ...option,
    name: names[index]!,
    question: `How far will ${names[index]!} go?`,
    market: getAddress(option.market),
    upToken: getAddress(option.upToken!),
    downToken: getAddress(option.downToken!),
    underlyingToken: getAddress(option.underlyingToken!),
  }));
  const detail = {
    ...base,
    name: question,
    options,
    parentMarket: getAddress(`0x${id.padStart(40, "c")}`),
    deployer: DEPLOYER,
    description: null,
    iconUri: null,
    heroUri: null,
    question,
    itemName: "Film",
    itemNamePlural: "Films",
    metadataResolved: true,
    deployedChildCount: names.length,
    setupComplete: true,
    collateralToken: SDAI,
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
          collateral: SDAI.toLowerCase() as Address,
          parentInvalid: DEPLOYER,
          branches: [],
        },
        branches: options.map(() => ({
          up: { status: "live", sqrtPriceX96: 1n, liquidity: 1n, tickSpacing: 60 },
          down: { status: "missing" },
        })),
      },
      isError: false,
    },
    prices: prices.map((price, outcomeIndex) => ({ outcomeIndex, price, liquidity: WAD })),
    parent: { resolved: false } as ParentResolution,
    children: {},
    chart: options.map((option, index) => ({
      option,
      points: [{ timestamp: Math.floor(NOW / 1000), value: estimates?.[index] ?? 50 }],
    })),
    ledger: { splitCost: 0n, balances: {} },
  };
}

function group(members: Member[]) {
  world.members = members;
  world.group = {
    id: GROUP_ID,
    title: TITLE,
    members: members.map((each) => ({ id: each.detail.id, parentMarket: each.detail.parentMarket })),
  };
}

const of = (parentMarket: string | undefined) =>
  world.members.find((each) => each.detail.parentMarket.toLowerCase() === parentMarket?.toLowerCase());
const byId = (id: string | undefined) => world.members.find((each) => each.detail.id === id);
const ok = <T,>(data: T | undefined) => ({ data, isError: false, isPending: data === undefined });

beforeEach(() => {
  runs.built.length = 0;
  useEstimateStore.setState({ estimates: {} });
  vi.mocked(useIndexerBehind).mockReturnValue(false);
  vi.mocked(useAccount).mockImplementation(
    () => ({ address: VISITOR, addresses: [VISITOR], chainId: 100, chain: gnosis, isConnected: true }) as never,
  );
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
    (id, executor) => ok(executor === executorAddress(TRADE_FACTORY, VISITOR) ? byId(id)?.ledger : undefined) as never,
  );
  vi.mocked(useSettlement).mockImplementation(() => ok(undefined) as never);
});

const DRAMA = "Which dramas will the jury favour?";
const DOCS = "Which documentaries will the jury favour?";
const SHORTS = "Which shorts will the jury favour?";
const drama = (prices = [0.11, 0.52, 0.37], estimates?: number[]) =>
  member("7741", DRAMA, ["Northern Tide", "Glass Orchard", "Paper Moons"], prices, estimates);
const docs = (prices = [0.77, 0.08, 0.15], estimates?: number[]) =>
  member("8853", DOCS, ["Salt Roads", "Quiet Engines", "Ferry Lines"], prices, estimates);
const shorts = () => member("9962", SHORTS, ["Ember", "Wick"], [0.4, 0.6]);

const region = (question: string) => screen.getByRole("region", { name: question });
const rows = (question: string) => [...region(question).querySelectorAll<HTMLElement>(":scope > ol > li")];
const panelOf = (row: HTMLElement) => {
  const toggle = row.querySelector("button[aria-expanded]")!;
  return document.getElementById(toggle.getAttribute("aria-controls")!)!;
};
const decisionPrice = (question: string, film: string) => {
  const row = rows(question).find((each) => each.textContent!.includes(film))!;
  return within(panelOf(row)).getByTestId("decision-price").textContent;
};

describe("the group page as one market (acceptance)", () => {
  it("A1 shows one header with the group title, one chart across every member's events and one list, and no group key, session index or deployer address", async () => {
    const members = [drama(), docs(), shorts()];
    group(members);
    render(<GroupPage groupId={GROUP_ID} />);

    expect(screen.getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent)).toEqual([TITLE]);

    const charts = await screen.findAllByTestId("chart");
    expect(charts).toHaveLength(1);
    const series = charts[0]!.getAttribute("data-series")!.split(",");
    expect(series).toEqual(members.flatMap((each) => each.detail.options.map((option) => option.market)));

    const lists = [DRAMA, DOCS, SHORTS].map((question) => region(question).querySelector(":scope > ol")!);
    expect(lists.map((list) => list.children.length)).toEqual([3, 3, 2]);

    const text = document.body.textContent!;
    for (const leak of [
      GROUP_ID,
      GROUP_KEY,
      DEPLOYER,
      DEPLOYER.toLowerCase(),
      DEPLOYER.slice(0, 6),
      DEPLOYER.slice(-4),
      DEPLOYER.toLowerCase().slice(-4),
      "7741",
      "8853",
      "9962",
    ]) {
      expect(text).not.toContain(leak);
    }
    expect(text).not.toMatch(/\bsession\s*#?\d/i);
    expect(text).not.toMatch(/\b(member|part)\s*#?\d/i);
  });

  it("A2 reads each event's decision price against its own session, and ranks nothing across sessions by it", () => {
    // index 0 is priced 0.11 in one session and 0.77 in the other; rows follow each session's own estimates
    group([drama([0.11, 0.52, 0.37], [20, 90, 60]), docs([0.77, 0.08, 0.15], [10, 30, 80])]);
    render(<GroupPage groupId={GROUP_ID} />);

    const asked = vi.mocked(useParentPrices).mock.calls.map(([session]) => session?.parentMarket?.toLowerCase());
    for (const each of world.members) expect(asked).toContain(each.detail.parentMarket.toLowerCase());
    expect(decisionPrice(DRAMA, "Northern Tide")).toBe("0.1100 sDAI");
    expect(decisionPrice(DRAMA, "Glass Orchard")).toBe("0.5200 sDAI");
    expect(decisionPrice(DRAMA, "Paper Moons")).toBe("0.3700 sDAI");
    expect(decisionPrice(DOCS, "Salt Roads")).toBe("0.7700 sDAI");
    expect(decisionPrice(DOCS, "Quiet Engines")).toBe("0.0800 sDAI");
    expect(decisionPrice(DOCS, "Ferry Lines")).toBe("0.1500 sDAI");

    const names = (question: string) =>
      rows(question).map((row) => ["Northern Tide", "Glass Orchard", "Paper Moons", "Salt Roads", "Quiet Engines", "Ferry Lines"].find((name) => row.textContent!.includes(name)));
    // by each session's own market estimate, not by decision price (which would put Salt Roads, then Glass Orchard, first)
    expect(names(DRAMA)).toEqual(["Glass Orchard", "Paper Moons", "Northern Tide"]);
    expect(names(DOCS)).toEqual(["Ferry Lines", "Quiet Engines", "Salt Roads"]);
    // the highest decision price in the group (0.77) is not lifted out of its own session
    expect(region(DRAMA).textContent).not.toContain("Salt Roads");
    expect(region(DOCS).textContent).not.toContain("Glass Orchard");
  });

  it("A3 places one grouped prediction from the group page: one amount, the share review before signing, sub-runs through createGroupPredictRun with tab ownership; a stored run is recovered and can be reset", async () => {
    const [a, b] = [drama(), docs()];
    group([a, b]);
    useEstimateStore.setState({
      estimates: {
        [a.detail.parentMarket.toLowerCase()]: { [a.detail.options[0]!.market.toLowerCase()]: 70 },
        [b.detail.parentMarket.toLowerCase()]: { [b.detail.options[2]!.market.toLowerCase()]: 20 },
      },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { unmount } = render(<GroupPage groupId={GROUP_ID} />, { wrapper });

    // one Predict for the whole group, across both sessions' estimates
    expect(screen.getAllByRole("button", { name: /^Predict\b/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Predict 2 estimates" }));
    const dialog = await screen.findByRole("dialog");

    // one amount for the group, and a share per session before anything is signed
    expect(within(dialog).getAllByRole("spinbutton")).toHaveLength(1);
    await userEvent.click(within(dialog).getByRole("spinbutton"));
    await userEvent.paste("10");
    expect(await within(dialog).findByRole("button", { name: "Adjust" })).toBeInTheDocument();
    expect(within(dialog).getAllByText(DRAMA).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText(DOCS).length).toBeGreaterThan(0);

    const [run] = live();
    expect(run).toBeDefined();
    expect(run!.args.ownership).toBeDefined();
    expect(run!.args.groupId).toContain(GROUP_ID);
    expect(run!.calls).not.toContain("start");

    await userEvent.click(within(dialog).getByRole("button", { name: /^Predict/ }));
    await waitFor(() => expect(live()[0]!.calls.filter((call) => call === "start")).toHaveLength(1));
    const request = live()[0]!.args.request();
    expect(request.shares).toHaveLength(2);
    expect(request.shares.every((share) => share > 0n)).toBe(true);
    expect(request.shares.reduce((sum, share) => sum + share, 0n)).toBe(10n * WAD);
    expect(live()[0]!.args.members().map((each) => each.sessionId)).toEqual([a.detail.id, b.detail.id]);
    unmount();

    // a run stored for this wallet: recovered on load, Resume in place of Predict, and Discard resets it
    runs.built.length = 0;
    const flowId = predictGroupFlowId(GROUP_ID, VISITOR);
    writeJournal(predictRunStore(), flowId, {
      request,
      members: [],
      entries: { [a.detail.id]: { state: "pending" }, [b.detail.id]: { state: "pending" } },
    });
    try {
      render(<GroupPage groupId={GROUP_ID} />, { wrapper });
      const resume = await screen.findByRole("button", { name: "Resume" });
      await waitFor(() => expect(resume).toBeEnabled());
      expect(screen.queryByRole("button", { name: /^Predict\b/ })).toBeNull();
      await userEvent.click(resume);
      await screen.findByRole("dialog");
      await waitFor(() => expect(live().some((each) => each.calls.includes("recover"))).toBe(true));

      const recovering = live().find((each) => each.calls.includes("recover"))!;
      recovering.progress = {
        stage: "review",
        subRuns: [],
        recovered: request,
        mayDiscard: true,
      };
      for (const listener of recovering.listeners) listener();
      await userEvent.click(await within(screen.getByRole("dialog")).findByRole("button", { name: "Discard" }));
      expect(recovering.calls).toContain("reset");
    } finally {
      predictRunStore().clear(flowId);
    }
  });
});

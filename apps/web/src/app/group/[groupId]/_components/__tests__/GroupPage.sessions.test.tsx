import { render, screen, within } from "@testing-library/react";
import { getAddress, type Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useLiquidityPools } from "@/features/liquidity/api/getLiquidityPools";
import { useParentPrices, type ParentPrice } from "@/features/liquidity/api/getParentPrices";
import type { SessionPools } from "@/features/liquidity/types";
import { useSessionResolution } from "@/features/resolution/api/useSessionResolution";
import { useSession } from "@/features/sessions/api/getSession";
import { useSessionChart } from "@/features/sessions/api/getSessionChart";
import { useSessionGroup, type SessionGroup } from "@/features/sessions/api/getSessionGroup";
import { useSessionLedger, type SessionLedger } from "@/features/sessions/api/getSessionLedger";
import { useSessionStats } from "@/features/sessions/api/getSessionStats";
import type { SessionDetail, SessionPool, SessionStats } from "@/features/sessions/types";
import { groupOption, groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import type { ParentResolution } from "@/types/sessionResolution";

import { GroupPage } from "../GroupPage";
import { useSettlement } from "../useSettlement";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("wagmi", () => ({ useAccount: vi.fn() }));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => "0xfac7000000000000000000000000000000000001",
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
vi.mock("@/features/sessions/components/SessionChart", () => ({
  SessionChart: ({ startTime, endTime }: { startTime: number; endTime: number | null }) => (
    <div data-testid="chart" data-start={startTime} data-end={endTime ?? "now"} />
  ),
}));

const WAD = 10n ** 18n;
const OWNER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const DAY = 86_400_000;
const NOW = Date.now();

interface Member {
  detail: SessionDetail | null;
  stats: SessionStats;
  pools: { data: SessionPools | undefined; isError: boolean };
  prices: ParentPrice[];
  parent: ParentResolution | Error;
  ledger: SessionLedger;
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
    question: "Which events rate highest?",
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
  vi.mocked(useAccount).mockImplementation(() => ({ address: world.connected ? OWNER : undefined }) as never);
  vi.mocked(useSessionGroup).mockImplementation(() => ok(world.group) as never);
  vi.mocked(useSession).mockImplementation((parentMarket) => ok(of(parentMarket)?.detail) as never);
  vi.mocked(useSessionStats).mockImplementation((id) => ok(byId(id)?.stats) as never);
  vi.mocked(useSessionChart).mockImplementation((session) => ok(session ? [] : undefined) as never);
  vi.mocked(useLiquidityPools).mockImplementation(
    (markets) => (of(markets?.parentMarket)?.pools ?? ok(undefined)) as never,
  );
  vi.mocked(useParentPrices).mockImplementation((session) => ok(of(session?.parentMarket)?.prices) as never);
  vi.mocked(useSessionResolution).mockImplementation(
    (read) =>
      ({
        parent: [...world.members.values()].find((each) => each.detail?.id === String(read?.sessionId))?.parent,
        children: {},
        recheckParent: undefined,
      }) as never,
  );
  vi.mocked(useSessionLedger).mockImplementation((id) => ok(byId(id)?.ledger) as never);
  vi.mocked(useSettlement).mockImplementation(() => ok(undefined) as never);
});

const block = (name: string) => screen.getByRole("heading", { level: 2, name }).closest("section")!;
const events = (name: string) => within(block(name)).getAllByRole("listitem");

describe("the group page shows each member's decision prices in its own block", () => {
  const first = () =>
    member("13", 27, {
      prices: Array.from({ length: 27 }, (_, index) => (index === 5 ? 0.09 : 0.03 + index / 10_000)),
    });
  const second = () =>
    member("14", 24, { prices: Array.from({ length: 24 }, (_, index) => (index === 20 ? 0.3 : 0.2 + index / 10_000)) });

  it("lists each session under its own divider, with its name and event count", () => {
    group("Devcon 8 events", [first(), second()]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(events("Session 13")).toHaveLength(27);
    expect(events("Session 14")).toHaveLength(24);
    expect(within(block("Session 13")).getByText("27 events")).toBeTruthy();
    expect(within(block("Session 14")).getByText("24 events")).toBeTruthy();
  });

  it("ranks each block by its own prices, and leads each with its own top event", () => {
    group("Devcon 8 events", [first(), second()]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const [top13] = events("Session 13");
    const [top14] = events("Session 14");
    expect(top13!.textContent).toContain("Event 13.5");
    expect(top13!.textContent).toContain("Leads this session");
    expect(top14!.textContent).toContain("Event 14.20");
    expect(top14!.textContent).toContain("Leads this session");
    expect(screen.getAllByText("Leads this session")).toHaveLength(2);
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("flags zero-liquidity rows, and every row of a closed session", () => {
    const closed = member("15", 2, { closesInDays: -1, hasLiquidity: false, liquidity: WAD });
    group("Devcon 8 events", [member("16", 2, { liquidity: 0n }), closed]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    for (const row of events("Session 16")) {
      expect(row.textContent).toContain("No liquidity");
      expect(row.textContent).not.toContain("Not trading");
    }
    for (const row of events("Session 15")) {
      expect(row.textContent).toContain("Not trading");
      expect(row.textContent).not.toContain("No liquidity");
    }
  });

  it("does not flag a member whose status is unknown, or whose pools read failed before its resolution date", () => {
    const unknown = member("17", 2, { parent: new Error("rpc") });
    const unread = { ...member("18", 2), pools: { data: undefined, isError: true } };
    group("Devcon 8 events", [unknown, unread]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(within(block("Session 17")).getByText("Status unknown")).toBeTruthy();
    expect(within(block("Session 18")).getByText("Trading")).toBeTruthy();
    expect(screen.queryByText("Not trading")).toBeNull();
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

    for (const row of events("Session 19")) expect(row.textContent).toContain("Invalid");
    for (const row of [...events("Session 20"), ...events("Session 21")])
      expect(row.textContent).not.toMatch(/Invalid|selected/);
  });

  it("charts each member from its own opening", async () => {
    group("Devcon 8 events", [member("22", 2, { opensAgoDays: 5 }), member("23", 2, { opensAgoDays: 1 })]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const start = (name: string) => Number(within(block(name)).getByTestId("chart").getAttribute("data-start"));
    await screen.findAllByTestId("chart");
    expect(start("Session 22")).toBe(Math.floor((NOW - 5 * DAY) / 1000));
    expect(start("Session 23")).toBe(Math.floor((NOW - DAY) / 1000));
  });

  it("ends a closed member's chart at its own close, and a trading one's at now", async () => {
    const closed = member("24", 2, { closesInDays: -1, hasLiquidity: false });
    group("Devcon 8 events", [closed, member("25", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    const end = (name: string) => within(block(name)).getByTestId("chart").getAttribute("data-end");
    await screen.findAllByTestId("chart");
    expect(end("Session 24")).toBe(String(Math.floor((NOW - DAY) / 1000)));
    expect(end("Session 25")).toBe("now");
  });
});

describe("the group page's totals", () => {
  const totals = () => screen.getByRole("region", { name: "Group totals" });
  const figure = (label: string) => within(totals()).getByText(label).nextElementSibling?.textContent;

  it("adds each member's volume in sDAI at its own outcome count", () => {
    group("Devcon 8 events", [
      member("31", 5, { volume: 100n * WAD }),
      member("32", 10, { volume: 100n * WAD }),
      member("33", 4, { volume: 100n * WAD }),
    ]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(figure("Volume")).toBe("~55 sDAI");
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

  it("says it could not read every session where a member's session is missing", () => {
    group("Devcon 8 events", [member("35", 2), { ...member("36", 2), detail: null }]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(within(totals()).getAllByText("Could not read every session. Reload in a moment.")).toHaveLength(2);
    expect(screen.getByText(/Could not load session 901 of this group/)).toBeTruthy();
  });

  it("asks a visitor with no wallet to connect one", () => {
    world.connected = false;
    group("Devcon 8 events", [member("37", 2)]);
    render(<GroupPage groupId="0xdeployer-devcon-8" />);

    expect(within(totals()).getByText("Connect a wallet to see your trades.")).toBeTruthy();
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

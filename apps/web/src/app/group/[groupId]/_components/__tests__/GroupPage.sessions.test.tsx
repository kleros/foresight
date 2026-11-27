import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { DocumentNode, OperationDefinitionNode } from "graphql";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ParentPrice } from "@/features/liquidity/types";
import {
  fetchSessionResolution,
  type ParentResolution,
  type SessionResolution,
} from "@/features/resolution/api/getSessionResolution";
import type { SessionStats } from "@/features/sessions/types";
import { sessionChildRow, sessionDetailColumns } from "@/features/sessions/utils/__tests__/fixtures";

import { fetchGraphql } from "@/lib/graphql/batcher";

import type { MyTrades } from "@/app/market/[parentMarket]/_components/useMyTrades";

import { GroupPage } from "../GroupPage";

/** The group page shows each member's events, status, chart window and figures from that member's own reads. */

const WAD = 10n ** 18n;

/** Per session id; a member missing here is read as never traded in. */
let tradesById: Record<string, MyTrades> = {};
/** Per session id; a member missing here has no stats yet. */
let statsById: Record<string, SessionStats | Error> = {};
let poolsRead: { data?: { branches: unknown[] }; isError: boolean } = {
  data: { branches: [{ up: { status: "live" }, down: { status: "missing" } }] },
  isError: false,
};
/** Per parent market, by parent outcome index; a member missing here has its prices unread. */
let pricesByMarket: Record<string, (ParentPrice | null)[] | Error> = {};
/** Parent markets whose last price read failed after an earlier one succeeded. */
let refetchFailed = new Set<string>();

vi.mock("@/features/resolution/api/getSessionResolution", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/resolution/api/getSessionResolution")>()),
  fetchSessionResolution: vi.fn(),
}));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => "0x5f00000000000000000000000000000000000000",
}));
vi.mock("@/features/liquidity/api/getLiquidityPools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/liquidity/api/getLiquidityPools")>()),
  useLiquidityPools: (markets: { parentMarket: string } | undefined) =>
    markets
      ? { ...poolsRead, data: poolsRead.data && { ...poolsRead.data, session: { parentMarket: markets.parentMarket } } }
      : { data: undefined, isError: false },
  useParentPrices: (session: { parentMarket: string } | undefined) => {
    const prices = session && pricesByMarket[session.parentMarket];
    if (prices instanceof Error) return { data: undefined, isError: true };
    return { data: prices, isError: session !== undefined && refetchFailed.has(session.parentMarket) };
  },
}));
vi.mock("@/features/sessions/api/getSessionStats", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/sessions/api/getSessionStats")>()),
  useSessionStats: (sessionId: string | undefined) => {
    const stats = sessionId === undefined ? undefined : statsById[sessionId];
    return stats instanceof Error ? { data: undefined, isError: true } : { data: stats, isError: false };
  },
}));
vi.mock("@/app/market/[parentMarket]/_components/useMyTrades", () => ({
  useMyTrades: ({ id }: { id: string }): MyTrades => tradesById[id] ?? { status: "disconnected" },
}));
vi.mock("@/features/sessions/api/verifySession", () => ({
  verifySession: async (_client: unknown, _chain: number, row: unknown) => row,
}));
vi.mock("@/features/sessions/components/SessionChart", () => ({
  SessionChart: ({ startTime, endTime }: { startTime: number; endTime: number }) => (
    <div data-testid="member-chart" data-start={startTime} data-end={endTime} />
  ),
}));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://cdn.example.link/ipfs" }));

const fetchMock = vi.mocked(fetchGraphql);
const readerMock = vi.mocked(fetchSessionResolution);

const hex = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;

/** Member 21 opened first; member 22 opened a day later. Both resolution dates have passed. */
const MEMBERS = [
  { id: "21", parentMarket: hex(0x2100), title: "Morning talks", openedAt: "1756000000", events: ["Keynote", "Panel"] },
  { id: "22", parentMarket: hex(0x2200), title: "Evening talks", openedAt: "1756086400", events: ["Workshop"] },
];

const INVALID: ParentResolution = {
  resolved: true,
  invalid: true,
  winningOutcomes: [],
  payoutNumerators: [0n, 0n, 1n],
  payoutDenominator: 1n,
};

const queryName = (document: DocumentNode) =>
  document.definitions.find((d): d is OperationDefinitionNode => d.kind === "OperationDefinition")?.name?.value;

/** `reversed`: the indexer serves each member's children last outcome first. */
function indexerHolds(group: boolean, { reversed = false } = {}) {
  fetchMock.mockImplementation(async (document, variables) => {
    const name = queryName(document);
    if (name === "SessionGroupMembers") {
      return {
        SessionGroup: group
          ? [{ id: "g", title: "Talks week", sessions: MEMBERS.map(({ parentMarket }) => ({ parentMarket })) }]
          : [],
      };
    }
    if (name === "SessionDetail") {
      const member = MEMBERS.find(
        ({ parentMarket }) => parentMarket === (variables as { parentMarket: string }).parentMarket,
      )!;
      const children = member.events.map((event, index) =>
        sessionChildRow({
          id: hex(Number(member.id) * 16 + index),
          parentOutcomeIndex: String(index),
          parentOutcome: event,
          displayName: event,
        }),
      );
      return {
        Session: [
          {
            ...sessionDetailColumns,
            id: member.id,
            parentMarket: member.parentMarket,
            title: member.title,
            outcomeCount: String(member.events.length),
            deployedChildCount: String(member.events.length),
            openedAt: member.openedAt,
            openingTime: "1756900800",
            children: reversed ? children.reverse() : children,
          },
        ],
      };
    }
    if (name === "SessionChart") return { Pool: [] };
    throw new Error(`unexpected query ${name}`);
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <GroupPage groupId="g" />
    </QueryClientProvider>,
  );
}

const section = (title: string) => screen.findByRole("region", { name: title });

/** Stats whose swaps moved `volume` underlying and `notional` outcome tokens, in wei. */
const statsOf = (volume: bigint, notional: bigint): SessionStats => ({
  traders: 1,
  volumeUnderlying: volume,
  volumeOutcome: notional,
  pools: [],
});

/** A visitor's trades in one member, in wei of its underlying; `values` marks each position at spot, null where unavailable. */
const tradedIn = (cost: bigint, pnl: bigint, excluded = 0, values: (bigint | null)[] = []): MyTrades => ({
  status: "ready",
  trades: [],
  positions: values.map(
    (value) =>
      ({
        pnl: value === null ? { available: false } : { available: true, cost: 0n, value, pnl: value },
      }) as Extract<MyTrades, { status: "ready" }>["positions"][number],
  ),
  total: { cost, pnl, excluded },
});

/** sDAI per outcome token, at the in-range liquidity given in whole tokens. */
const priced = (price: number, liquidity: bigint): ParentPrice => ({
  priceWad: BigInt(Math.round(price * 1e6)) * 10n ** 12n,
  liquidity: liquidity * WAD,
});

/** A member's rows as shown, top first; each row's text ends with the member's own title. */
const expectRows = async (title: string, rows: string[]) => {
  const region = await section(title);
  await waitFor(() =>
    expect(
      within(region)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(rows.map((row) => `${row}${title}`)),
  );
};

const totalOf = (list: HTMLElement, label: string) =>
  within(list).getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

beforeEach(() => {
  fetchMock.mockReset();
  readerMock.mockReset();
  tradesById = {};
  statsById = { "21": statsOf(0n, 0n), "22": statsOf(0n, 0n) };
  poolsRead = {
    data: { branches: [{ up: { status: "live" }, down: { status: "missing" } }] },
    isError: false,
  };
  pricesByMarket = {};
  refetchFailed = new Set();
  readerMock.mockImplementation(async (_client, { sessionId }): Promise<SessionResolution> => ({
    parent: sessionId === 21n ? INVALID : { resolved: false },
    children: {},
  }));
});

describe("GroupPage", () => {
  it("lists every member's events under its own session, with its own result", async () => {
    indexerHolds(true);
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "Talks week" })).toBeInTheDocument();
    const morning = await section("Morning talks");
    const evening = await section("Evening talks");
    await waitFor(() => expect(within(morning).getAllByText("Invalid")).toHaveLength(2));
    expect(within(morning).getByText("Keynote")).toBeInTheDocument();
    expect(within(morning).getByText("Panel")).toBeInTheDocument();
    expect(within(evening).getByText("Workshop")).toBeInTheDocument();
    expect(within(evening).queryByText("Invalid")).toBeNull();
    expect(within(morning).getByText("Resolved")).toBeInTheDocument();
    expect(within(evening).getByText("Trading")).toBeInTheDocument();
  });

  it("starts each member's chart at its own opening and ends it at its own close", async () => {
    indexerHolds(true);
    renderPage();

    const charts = await waitFor(() => {
      const found = screen.getAllByTestId("member-chart");
      expect(found).toHaveLength(2);
      return found;
    });
    expect(charts.map((chart) => chart.dataset.start)).toEqual(["1756000000", "1756086400"]);
    expect(charts[0]!.dataset.end).toBe("1756900800");
    // the trading member still has liquidity past its resolution date, so its line runs to now
    expect(Number(charts[1]!.dataset.end)).toBeGreaterThan(1756900800);
  });

  it("names each row's own session", async () => {
    indexerHolds(true);
    renderPage();

    for (const { title, events } of MEMBERS) {
      const items = await waitFor(() => {
        const found = within(screen.getByRole("region", { name: title })).getAllByRole("listitem");
        expect(found).toHaveLength(events.length);
        return found;
      });
      for (const item of items) expect(within(item).getByText(title)).toBeInTheDocument();
    }
  });

  it("ranks each member's events by its own decision prices, with its own leader and flags", async () => {
    // every event of the evening member prices above every event of the morning member
    pricesByMarket = {
      [MEMBERS[0]!.parentMarket]: [priced(0.2, 5n), priced(0.7, 5n)],
      [MEMBERS[1]!.parentMarket]: [priced(0.9, 0n)],
    };
    indexerHolds(true);
    renderPage();

    await expectRows("Morning talks", [
      "PanelLeading in this sessionInvalidNot trading0.7 sDAI",
      "KeynoteInvalidNot trading0.2 sDAI",
    ]);
    await expectRows("Evening talks", ["WorkshopLeading in this sessionNo liquidity0.9 sDAI"]);
    expect(within(await section("Morning talks")).getByText("2 directors")).toBeInTheDocument();
    expect(within(await section("Evening talks")).getByText("1 director")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/%|probab/i);
  });

  it("gives each event the price of its own outcome index, whatever order the indexer serves them in", async () => {
    pricesByMarket = { [MEMBERS[0]!.parentMarket]: [priced(0.2, 5n), priced(0.7, 5n)] };
    indexerHolds(true, { reversed: true });
    renderPage();

    await expectRows("Morning talks", [
      "PanelLeading in this sessionInvalidNot trading0.7 sDAI",
      "KeynoteInvalidNot trading0.2 sDAI",
    ]);
  });

  it("flags an event with no parent pool and leads with the priced one", async () => {
    pricesByMarket = { [MEMBERS[0]!.parentMarket]: [null, priced(0.25, 1n)] };
    indexerHolds(true);
    renderPage();

    await expectRows("Morning talks", [
      "PanelLeading in this sessionInvalidNot trading0.25 sDAI",
      "KeynoteInvalidNo liquidity · Not trading-",
    ]);
  });

  it("says so in a member's block where its decision prices cannot be read", async () => {
    pricesByMarket = {
      [MEMBERS[0]!.parentMarket]: [priced(0.2, 5n), priced(0.7, 5n)],
      [MEMBERS[1]!.parentMarket]: new Error("HTTP request failed"),
    };
    indexerHolds(true);
    renderPage();

    const evening = await section("Evening talks");
    expect(
      await within(evening).findByText("Could not read this session's decision prices. Reload in a moment."),
    ).toBeInTheDocument();
    await expectRows("Evening talks", ["Workshop-"]);
    expect(
      within(await section("Morning talks")).queryByText(/Could not read this session's decision prices/),
    ).toBeNull();
  });

  it("keeps a member's last read prices, with no failure note, where a later price read fails", async () => {
    pricesByMarket = { [MEMBERS[1]!.parentMarket]: [priced(0.9, 0n)] };
    refetchFailed = new Set([MEMBERS[1]!.parentMarket]);
    indexerHolds(true);
    renderPage();

    await expectRows("Evening talks", ["WorkshopLeading in this sessionNo liquidity0.9 sDAI"]);
    expect(screen.queryByText(/Could not read this session's decision prices/)).toBeNull();
  });

  it("shows a member as Status unknown, its chart ending at its close, where its pools cannot be read", async () => {
    poolsRead = { data: undefined, isError: true };
    indexerHolds(true);
    renderPage();

    const evening = await section("Evening talks");
    expect(await within(evening).findByText("Status unknown")).toBeInTheDocument();
    expect(within(evening).queryByText("Trading")).toBeNull();
    const chart = await waitFor(() => within(evening).getByTestId("member-chart"));
    expect(chart.dataset.end).toBe("1756900800");
  });

  it("sums each member's volume and the visitor's figures in sDAI at the member's own outcome count", async () => {
    // member 21 has 2 events and member 22 has 1: pooled over one count, 200 underlying would read 100 or 200
    statsById = { "21": statsOf(100n * WAD, 30n * WAD), "22": statsOf(100n * WAD, 5n * WAD) };
    tradesById = {
      "21": tradedIn(40n * WAD, -100n * WAD, 1, [60n * WAD, null]),
      "22": tradedIn(4n * WAD, 10n * WAD, 0, [3n * WAD]),
    };
    indexerHolds(true);
    renderPage();

    const list = await waitFor(() => screen.getByLabelText("Group totals"));
    expect(totalOf(list, "Volume")).toBe("~150 sDAI");
    expect(totalOf(list, "Notional volume")).toBe("~20 sDAI");
    expect(totalOf(list, "Your cost")).toBe("~24 sDAI");
    expect(totalOf(list, "Your positions")).toBe("~33 sDAI");
    expect(totalOf(list, "Your P&L")).toBe("~-40 sDAI");
  });

  it("shows no figures of the visitor's where they traded in no member", async () => {
    statsById = { "21": statsOf(10n * WAD, 0n), "22": statsOf(1n * WAD, 0n) };
    indexerHolds(true);
    renderPage();

    const list = await waitFor(() => screen.getByLabelText("Group totals"));
    expect(totalOf(list, "Volume")).toBe("~6 sDAI");
    expect(within(list).queryByText("Your P&L")).toBeNull();
    expect(screen.queryByText(/Excludes positions/)).toBeNull();
  });

  it("says so where a member's P&L leaves positions out", async () => {
    tradesById = { "22": tradedIn(WAD, WAD, 1) };
    indexerHolds(true);
    renderPage();

    expect(await screen.findByText("Excludes positions whose P&L could not be worked out.")).toBeInTheDocument();
  });

  it("shows no group totals where a member's figures cannot be read", async () => {
    statsById = { "21": statsOf(WAD, WAD), "22": new Error("HTTP request failed") };
    indexerHolds(true);
    renderPage();

    expect(
      await screen.findByText("Could not read every session's figures, so the group totals are not shown."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Group totals")).toBeNull();
  });

  it("says so where the indexer holds no such group", async () => {
    indexerHolds(false);
    renderPage();

    expect(await screen.findByRole("heading", { name: "No group found" })).toBeInTheDocument();
  });

  it("says so where the group read fails", async () => {
    fetchMock.mockRejectedValue(new Error("HTTP request failed"));
    renderPage();

    expect(await screen.findByRole("heading", { name: "Could not load this group" })).toBeInTheDocument();
  });

  it("keeps the other members where one member's read fails", async () => {
    indexerHolds(true);
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (document, variables) => {
      const failing = (variables as { parentMarket?: string }).parentMarket === MEMBERS[0]!.parentMarket;
      if (queryName(document) === "SessionDetail" && failing) throw new Error("HTTP request failed");
      return answer(document, variables);
    });
    renderPage();

    expect(await screen.findByText("Could not load this session. Reload in a moment.")).toBeInTheDocument();
    expect(within(await section("Evening talks")).getByText("Workshop")).toBeInTheDocument();
  });
});

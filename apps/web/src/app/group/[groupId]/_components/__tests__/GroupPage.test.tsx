import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { DocumentNode, OperationDefinitionNode } from "graphql";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchSessionResolution,
  type ParentResolution,
  type SessionResolution,
} from "@/features/resolution/api/getSessionResolution";
import { sessionChildRow, sessionDetailColumns } from "@/features/sessions/utils/__tests__/fixtures";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { GroupPage } from "../GroupPage";

/** The group page shows each member's events, status and chart window from that member's own reads. */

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
  useLiquidityPools: (markets: unknown) => ({
    data: markets ? { session: {}, branches: [{ up: { status: "live" }, down: { status: "missing" } }] } : undefined,
  }),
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

function indexerHolds(group: boolean) {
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
            children,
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

beforeEach(() => {
  fetchMock.mockReset();
  readerMock.mockReset();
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

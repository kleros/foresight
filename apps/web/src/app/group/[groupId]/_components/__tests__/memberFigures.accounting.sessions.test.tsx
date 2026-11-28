import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { DocumentNode, OperationDefinitionNode } from "graphql";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution } from "@/features/resolution/api/getSessionResolution";
import { fetchRedeemScope } from "@/features/resolution/api/getTradeWalletRedeem";
import { createFakeIndexer, type Tables } from "@/features/sessions/api/__tests__/support/fakeIndexer";
import {
  baseTables,
  executorRow,
  OPTIONS,
  predictionRow,
  SESSION_ID,
  traderAddress,
  txHash,
  wei,
} from "@/features/sessions/api/__tests__/support/tradeHistoryFixtures";
import { sessionLedgerPrefix } from "@/features/sessions/api/getSessionLedger";
import type { SessionDetail } from "@/features/sessions/types";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { addresses } from "@/testing/fixtures";
import type { ParentResolution, SessionResolution } from "@/types/sessionResolution";

import { WAITING_REREAD_MS } from "../../../../market/[parentMarket]/_components/useTradeWalletRedeem";
import { GroupPage } from "../GroupPage";
import { groupTotals } from "../memberFigures";
import { useMemberFigures } from "../useMemberFigures";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/features/resolution/api/getSessionResolution", () => ({ fetchSessionResolution: vi.fn() }));
vi.mock("@/features/resolution/api/getTradeWalletRedeem", () => ({ fetchRedeemScope: vi.fn() }));
vi.mock("@/lib/trade-executor/executor", () => ({
  executorAddress: () => "0x777777777777777777777777777777777777a001",
}));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => "0x1111111111111111111111111111111111111111",
  tradeExecutorFactoryAddress: () => "0x2222222222222222222222222222222222222222",
}));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: "0x1111111111111111111111111111111111111111" }) }));
vi.mock("@/features/trade-executor/api/getExecutor", () => ({
  useExecutor: () => ({ data: { deployed: "0x777777777777777777777777777777777777a001" }, isPending: false }),
}));
vi.mock("@/features/sessions/api/getSessionGroup", () => ({
  useSessionGroup: () => ({
    data: {
      id: "group",
      title: "Two events",
      members: [
        {
          sessionId: session.id,
          parentMarket: session.parentMarket,
          name: session.name,
          outcomeCount: session.outcomeCount,
        },
      ],
    },
    isError: false,
  }),
}));
vi.mock("@/features/sessions/api/getSession", () => ({ useSession: () => ({ data: session, isError: false }) }));
vi.mock("@/features/sessions/api/getSessionChart", () => ({
  useSessionChart: () => ({ data: undefined, isError: false }),
}));
vi.mock("../useMemberStatus", () => ({
  useMemberStatus: () => ({
    status: shownResolution.parent.resolved ? "resolved" : "trading",
    resolution: shownResolution,
    prices: [],
    pricesFailed: false,
  }),
}));

const WALLET = traderAddress(0);
const { gerwig, villeneuve } = OPTIONS;
const session: SessionDetail = {
  id: SESSION_ID,
  name: "Two events",
  parentMarket: addresses.parentMarket,
  deployer: addresses.parentMarket,
  description: null,
  iconUri: null,
  heroUri: null,
  question: "Which event?",
  itemName: null,
  itemNamePlural: null,
  metadataResolved: true,
  outcomeCount: 2,
  deployedChildCount: 2,
  setupComplete: true,
  openedAt: new Date("2026-01-01"),
  closesAt: new Date("2100-01-01"),
  collateralToken: addresses.underlyingToken,
  collateralDecimals: 18,
  collateralSymbol: "sDAI",
  invalidToken: addresses.invalidToken,
  blocks: [],
  options: [gerwig, villeneuve].map((option, outcomeIndex) => ({
    market: option.id as Address,
    name: option.name,
    color: "#336699",
    unit: null,
    lowerBound: 0,
    upperBound: 500,
    outcomeIndex,
    question: "Rating?",
    upToken: option.upToken as Address,
    downToken: option.downToken as Address,
    invalidToken: addresses.childInvalidToken,
    underlyingToken: option.underlyingToken as Address,
    blocks: [],
  })),
};

const position = (token: string, balance: string) => ({
  id: `${WALLET}-${token}`,
  executor_id: WALLET,
  token,
  balance: wei(balance),
});

const move = (id: string, token: string, amount: string, cost = "0") => ({
  id,
  session_id: SESSION_ID,
  account: WALLET,
  token,
  amount: wei(amount),
  cost: wei(cost),
  transactionHash: txHash(1),
});

const resolved: SessionResolution = {
  parent: {
    resolved: true,
    invalid: false,
    winningOutcomes: [0],
    payoutNumerators: [1n, 0n, 0n],
    payoutDenominator: 1n,
  },
  children: {
    0: {
      deployed: true,
      market: gerwig.id as Address,
      resolved: true,
      invalid: false,
      finalValue: 400,
      payoutNumerators: [2n, 8n, 0n],
      payoutDenominator: 10n,
    },
    1: { deployed: true, market: villeneuve.id as Address, resolved: false },
  },
};
let shownResolution = resolved;

beforeEach(() => {
  shownResolution = resolved;
  vi.mocked(fetchSessionResolution).mockResolvedValue(resolved);
  vi.mocked(fetchRedeemScope).mockResolvedValue({
    collateral: addresses.collateralToken,
    parentMarket: addresses.parentMarket,
    parentTokens: [gerwig.underlyingToken as Address, villeneuve.underlyingToken as Address, addresses.invalidToken],
    children: Object.fromEntries(
      session.options.map((option) => [
        option.outcomeIndex,
        { market: option.market, tokens: [option.downToken!, option.upToken!, option.invalidToken!] },
      ]),
    ),
  });
});

function ledger(): Tables {
  return {
    ...baseTables(),
    Executor: [executorRow(WALLET)],
    Prediction: [
      predictionRow({
        tx: txHash(1),
        executor: WALLET,
        option: gerwig,
        timestamp: 1_800_000_000,
        columns: {
          upDelta: wei("10"),
          upBalance: wei("10"),
          upSwapUnderlying: wei("-4"),
          upSwapTokens: wei("10"),
          upAvgPrice: wei("0.4"),
        },
      }),
    ],
    Position: [
      position(gerwig.underlyingToken, "6"),
      position(villeneuve.underlyingToken, "10"),
      position(gerwig.upToken, "10"),
    ],
    SessionMove: [
      move("split-0", gerwig.underlyingToken, "10", "10"),
      move("split-1", villeneuve.underlyingToken, "10"),
      move("split-invalid", addresses.invalidToken, "10"),
      move("buy-parent", gerwig.underlyingToken, "-4"),
      move("buy-up", gerwig.upToken, "10"),
    ],
  };
}

function serve(tables = ledger(), failing?: string) {
  const fake = createFakeIndexer(tables);
  vi.mocked(fetchGraphql).mockImplementation((async (document: DocumentNode, variables?: Record<string, unknown>) => {
    const name = document.definitions.find(
      (definition): definition is OperationDefinitionNode => definition.kind === "OperationDefinition",
    )?.name?.value;
    if (name === failing) throw new Error("Indexer unavailable");
    return fake.answer(document, variables);
  }) as typeof fetchGraphql);
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function read(tables = ledger(), failing?: string, parent: ParentResolution = { resolved: false }) {
  const client = serve(tables, failing);
  const view = renderHook(() => groupTotals([useMemberFigures(session, parent)]), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { ...view, client };
}

/** Lets the mocked reads answer under fake timers, where waitFor would never tick. */
async function settle() {
  for (let tick = 0; tick < 20; tick++) await act(() => vi.advanceTimersByTimeAsync(1));
}

function redeemedLedger() {
  const tables = ledger();
  tables.Position = [position(villeneuve.underlyingToken, "10")];
  tables.SessionMove!.push(
    move("redeem-parent", gerwig.underlyingToken, "-6"),
    move("redeem-up", gerwig.upToken, "-10"),
  );
  tables.Redeem = [
    {
      id: "redeem-parent",
      account: WALLET,
      session_id: SESSION_ID,
      parentOutcomeIndex: "0",
      childMarket_id: null,
      payout: wei("6"),
      transactionHash: txHash(2),
    },
    {
      id: "redeem-up",
      account: WALLET,
      session_id: SESSION_ID,
      parentOutcomeIndex: "0",
      childMarket_id: gerwig.id,
      payout: wei("8"),
      transactionHash: txHash(2),
    },
  ];
  return tables;
}

describe("group totals from the indexed trade wallet ledger", () => {
  it("includes the 10 sDAI split and the 16 parent tokens left after buying 10 UP for 4", async () => {
    const { result } = read();
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 10, positions: 9.5, pnl: -0.5 } });
  });

  it("reads the ledger, not the session page's wallet trades", async () => {
    vi.mocked(fetchGraphql).mockClear();
    const { result } = read(ledger(), "WalletTrades");
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    const operations = vi
      .mocked(fetchGraphql)
      .mock.calls.map(([document]) => (document as DocumentNode).definitions)
      .flat()
      .map((definition) => (definition as OperationDefinitionNode).name?.value);
    expect(operations).toContain("RealisedPnl");
    expect(operations).not.toContain("WalletTrades");
  });

  it("fails visitor totals when the split ledger cannot be read", async () => {
    const { result } = read(ledger(), "RealisedPnl");
    await waitFor(() => expect(result.current.visitor.state).toBe("failed"));
  });

  it("hides cached open amounts when the ledger refresh fails", async () => {
    const { result, client } = read();
    await waitFor(() => expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 10 } }));
    serve(ledger(), "RealisedPnl");
    await act(() => client.invalidateQueries({ queryKey: sessionLedgerPrefix(SESSION_ID) }));
    await waitFor(() => expect(result.current.visitor.state).toBe("failed"));
  });

  it("values a split's parent holdings even before any child trade", async () => {
    const tables = ledger();
    tables.Prediction = [];
    tables.Position = [position(gerwig.underlyingToken, "10"), position(villeneuve.underlyingToken, "10")];
    tables.SessionMove = tables.SessionMove!.filter((row) => String(row.id).startsWith("split"));
    const { result } = read(tables);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 10, positions: 10, pnl: 0 } });
  });

  it("subtracts a merge's returned collateral from the split cost", async () => {
    const tables = ledger();
    tables.SessionMove!.push(
      move("merge-0", gerwig.underlyingToken, "-3", "-3"),
      move("merge-1", villeneuve.underlyingToken, "-3"),
      move("merge-invalid", addresses.invalidToken, "-3"),
    );
    const { result } = read(tables);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 7, positions: 6.5, pnl: -0.5 } });
  });

  it("uses only this session's holdings when another session credits the same token", async () => {
    const tables = ledger();
    tables.Position = [
      position(gerwig.upToken, "110"),
      position(gerwig.underlyingToken, "106"),
      position(villeneuve.underlyingToken, "10"),
    ];
    tables.SessionMove!.push(
      { ...move("other-up", gerwig.upToken, "100", "100"), session_id: "another-session" },
      { ...move("other-parent", gerwig.underlyingToken, "100"), session_id: "another-session" },
      { ...move("other-account", gerwig.underlyingToken, "100", "100"), account: traderAddress(1) },
    );
    const { result } = read(tables);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 10, positions: 9.5, pnl: -0.5 } });
    expect(result.current.partial).toBe(false);
  });

  it("excludes an option with held tokens and no price, including its share of cost", async () => {
    const tables = ledger();
    tables.Pool = tables.Pool!.map((pool) =>
      pool.id === gerwig.upPool ? { ...pool, underlyingPerOutcome: null } : pool,
    );
    const { result } = read(tables);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 5, positions: 5, pnl: 0 } });
    expect(result.current.partial).toBe(true);
  });

  it("values resolved holdings at their payouts and keeps cost and P&L in collateral units", async () => {
    const { result } = read(ledger(), undefined, resolved.parent);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 10, positions: 14, pnl: 4 } });
    expect(result.current.partial).toBe(false);
  });

  it("keeps realised P&L after redemption and removes redeemed tokens from positions", async () => {
    const { result } = read(redeemedLedger(), undefined, resolved.parent);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 10, positions: 0, pnl: 4 } });
    expect(result.current.partial).toBe(false);
  });

  it("marks totals partial while a winning child's payout is unread", async () => {
    vi.mocked(fetchSessionResolution).mockResolvedValue({
      ...resolved,
      children: { ...resolved.children, 0: { deployed: true, market: gerwig.id as Address, resolved: false } },
    });
    const { result } = read(ledger(), undefined, resolved.parent);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 5, positions: 0, pnl: -5 } });
    expect(result.current.partial).toBe(true);
  });

  it("re-reads a waiting child's payout every 30 s and clears the partial mark once it is paid", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      vi.mocked(fetchSessionResolution).mockResolvedValue({
        ...resolved,
        children: { ...resolved.children, 0: { deployed: true, market: gerwig.id as Address, resolved: false } },
      });
      const { result } = read(ledger(), undefined, resolved.parent);
      await settle();
      expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 5, positions: 0, pnl: -5 } });
      expect(result.current.partial).toBe(true);

      vi.mocked(fetchSessionResolution).mockResolvedValue(resolved);
      await act(() => vi.advanceTimersByTimeAsync(WAITING_REREAD_MS));
      await settle();

      expect(result.current.visitor).toMatchObject({ state: "read", amounts: { cost: 10, positions: 14, pnl: 4 } });
      expect(result.current.partial).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails settled totals when the payout read fails", async () => {
    vi.mocked(fetchSessionResolution).mockRejectedValue(new Error("RPC unavailable"));
    const { result } = read(ledger(), undefined, resolved.parent);
    await waitFor(() => expect(result.current.visitor.state).toBe("failed"));
  });

  it("hides cached settled amounts when their refresh fails", async () => {
    const { result, client } = read(ledger(), undefined, resolved.parent);
    await waitFor(() => expect(result.current.visitor.state).toBe("read"));
    vi.mocked(fetchSessionResolution).mockRejectedValue(new Error("RPC unavailable"));
    await act(() => client.invalidateQueries({ queryKey: ["realised-pnl"] }));
    await waitFor(() => expect(result.current.visitor.state).toBe("failed"));
  });

  it.each([
    { name: "before redemption", tables: ledger, positions: "~14 sDAI" },
    { name: "after redemption", tables: redeemedLedger, positions: "~0 sDAI" },
  ])("renders resolved accounting through GroupPage $name", async ({ tables, positions }) => {
    const client = serve(tables());
    render(
      <QueryClientProvider client={client}>
        <GroupPage groupId="group" />
      </QueryClientProvider>,
    );
    const stat = (label: string) =>
      within(screen.getByRole("group", { name: "Group totals" })).getByText(`${label}:`).parentElement!.textContent;
    await waitFor(() => expect(stat("Your P&L")).toBe("Your P&L:+4 sDAI"));
    expect(stat("Your cost")).toBe("Your cost:~10 sDAI");
    expect(stat("Your positions")).toBe(`Your positions:${positions}`);
  });

  it("replaces an open member's amounts with a warning in GroupPage when the ledger refresh fails", async () => {
    shownResolution = { parent: { resolved: false }, children: {} };
    const client = serve();
    render(
      <QueryClientProvider client={client}>
        <GroupPage groupId="group" />
      </QueryClientProvider>,
    );
    const stat = (label: string) =>
      within(screen.getByRole("group", { name: "Group totals" })).getByText(`${label}:`).parentElement!.textContent;
    await waitFor(() => expect(stat("Your cost")).toBe("Your cost:~10 sDAI"));

    serve(ledger(), "RealisedPnl");
    await act(() => client.invalidateQueries({ queryKey: sessionLedgerPrefix(SESSION_ID) }));

    await waitFor(() => expect(stat("Your cost")).toBe("Your cost:-"));
    expect(stat("Your positions")).toBe("Your positions:-");
    expect(stat("Your P&L")).toBe("Your P&L:-");
    expect(screen.getByText(/Could not read every session/)).toBeInTheDocument();
  });
});

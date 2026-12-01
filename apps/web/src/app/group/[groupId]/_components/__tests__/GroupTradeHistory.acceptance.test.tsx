import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OperationDefinitionNode } from "graphql";
import { parseEther, type Address } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sessionChildRow, sessionDetailColumns } from "@/features/sessions/utils/__tests__/fixtures";
import { toSessionDetail } from "@/features/sessions/utils/toSessionDetail";

import { fetchGraphql } from "@/lib/graphql/batcher";
import type { GroupTradeKeysQuery, GroupTradeRowsQuery } from "@/lib/graphql/generated/graphql";
import { executorAddress } from "@/lib/trade-executor/executor";

import { addresses, GATEWAY } from "@/testing/fixtures";

import { GroupTradeHistory } from "../GroupTradeHistory";

const account = vi.hoisted(() => ({ address: undefined as string | undefined }));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: account.address }) }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
const FACTORY = "0xfac7000000000000000000000000000000000002" as Address;
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  tradeExecutorFactoryAddress: () => FACTORY,
}));
/* Production reads Gnosis; the test runner's default is the local chain, which has no explorer. */
vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: (await import("viem/chains")).gnosis,
  DEFAULT_CHAIN_ID: 100,
}));

const wei = (amount: string) => parseEther(amount).toString();

const GERWIG = addresses.childMarkets[0]!.toLowerCase();
const VILLENEUVE = addresses.childMarkets[1]!.toLowerCase();
const OWNER = "0x777777777777777777777777777777777777a001" as Address;
const OUTSIDER = "0x51d0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabeef";
const WALLET = executorAddress(FACTORY, OWNER).toLowerCase();
const OTHER_WALLET = "0x777777777777777777777777777777777777e002";
const TX_1 = `0x${"a1".repeat(32)}`;
const TX_2 = `0x${"a2".repeat(32)}`;
const TX_3 = `0x${"a3".repeat(32)}`;
const TX_EXTERNAL = `0x${"e1".repeat(32)}`;
const TX_EXTERNAL_2 = `0x${"e2".repeat(32)}`;
const NOW = 1_793_361_600;

/** Two questions with different outcome counts, so each converts its underlying to collateral at its own rate. */
const DETAILS = [
  toSessionDetail(
    {
      ...sessionDetailColumns,
      id: "1",
      marketName: "Who directs Dune 3?",
      outcomeCount: "2",
      children: [sessionChildRow({ id: GERWIG, displayName: "Greta Gerwig" })],
    },
    GATEWAY,
  ),
  toSessionDetail(
    {
      ...sessionDetailColumns,
      id: "2",
      marketName: "Who wins Best Picture?",
      outcomeCount: "4",
      children: [sessionChildRow({ id: VILLENEUVE, displayName: "Denis Villeneuve" })],
    },
    GATEWAY,
  ),
];

type Entry = GroupTradeKeysQuery["GroupPrediction"][number];
type PredictionRow = GroupTradeRowsQuery["Prediction"][number];

const entry = (id: string, block: number, executor: string, txs: string[]): Entry => ({
  id,
  blockNumber: String(block),
  timestamp: String(NOW - 600 + block),
  executor_id: executor,
  executor: { owner: executor === WALLET ? OWNER : OTHER_WALLET },
  transactionHashes: txs,
});

/** 10 UP bought for `paid`, moving UP from 0.4 to 0.5. */
const bought = (entryId: string, tx: string, session: string, market: string, paid: string, executor: string) => ({
  groupPrediction_id: entryId,
  transactionHash: tx,
  blockNumber: "100",
  timestamp: String(NOW - 500),
  childMarket_id: market,
  childMarket: { session_id: session, downToken: `${market}-down`, upToken: `${market}-up` },
  executor_id: executor,
  executor: { owner: executor === WALLET ? OWNER : OTHER_WALLET },
  downDelta: "0",
  upDelta: wei("10"),
  downBalance: "0",
  upBalance: wei("10"),
  downSwapUnderlying: "0",
  downSwapTokens: "0",
  upSwapUnderlying: `-${wei(paid)}`,
  upSwapTokens: wei("10"),
  downAvgPrice: null,
  upAvgPrice: null,
  downPriceBefore: null,
  downPriceAfter: null,
  upPriceBefore: wei("0.4"),
  upPriceAfter: wei("0.5"),
});

const ENTRIES = [entry("g-mine", 100, WALLET, [TX_1, TX_2]), entry("g-other", 90, OTHER_WALLET, [TX_3])];
const PREDICTIONS: PredictionRow[] = [
  // 4 underlying in a 2-outcome question and 8 in a 4-outcome one: 2 sDAI each
  bought("g-mine", TX_1, "1", GERWIG, "4", WALLET),
  bought("g-mine", TX_2, "2", VILLENEUVE, "8", WALLET),
  bought("g-other", TX_3, "1", GERWIG, "1", OTHER_WALLET),
];

const external = (tx: string, block: number, market: string, underlying: string) => ({
  transactionHash: tx,
  blockNumber: String(block),
  timestamp: String(NOW - 600 + block),
  sender: OUTSIDER,
  childMarket_id: market,
  outcomeAmount: `-${wei("10")}`,
  underlyingAmount: wei(underlying),
  pool: { outcomeIndex: 1 },
});

/** Two swaps straight through a pool in one transaction, and one in another. */
const EXTERNAL_SWAPS: GroupTradeRowsQuery["externalSwaps"] = [
  // 3 + 1 underlying in a 2-outcome question: 2 sDAI
  external(TX_EXTERNAL, 97, GERWIG, "3"),
  external(TX_EXTERNAL, 97, GERWIG, "1"),
  // 4 underlying in a 4-outcome question: 1 sDAI
  external(TX_EXTERNAL_2, 93, VILLENEUVE, "4"),
];

const operationOf = (document: unknown) =>
  (document as { definitions: OperationDefinitionNode[] }).definitions[0]!.name!.value;

type Variables = Record<string, unknown>;

function answer(document: unknown, variables: Variables): unknown {
  if (operationOf(document) === "GroupTradeKeys") {
    const executor = (variables.entries as { executor_id?: { _eq: string } }).executor_id?._eq;
    return {
      GroupPrediction: ENTRIES.filter((each) => !executor || each.executor_id === executor),
      Swap:
        variables.externalLimit === 0
          ? []
          : EXTERNAL_SWAPS.map((swap) => ({ blockNumber: swap.blockNumber, transactionHash: swap.transactionHash })),
    } satisfies GroupTradeKeysQuery;
  }
  if (operationOf(document) === "GroupTradeRows") {
    const entries = variables.entries as string[];
    const externals = variables.externalTxs as string[];
    return {
      Prediction: PREDICTIONS.filter((row) => entries.includes(row.groupPrediction_id ?? "")),
      predictionSwaps: [],
      externalSwaps: EXTERNAL_SWAPS.filter((row) => externals.includes(row.transactionHash)),
      Transfer: [],
    } satisfies GroupTradeRowsQuery;
  }
  throw new Error(`unexpected operation ${operationOf(document)}`);
}

function renderHistory() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<GroupTradeHistory groupId="0xdeployer-dune" sessions={["1", "2"]} details={DETAILS} />, {
    wrapper,
  });
}

const renderedRows = async (count: number) => {
  renderHistory();
  await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(count));
  return screen.getAllByRole("listitem");
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW * 1000);
  account.address = OWNER;
  vi.mocked(fetchGraphql).mockImplementation((async (document: unknown, variables?: Variables) =>
    answer(document, variables ?? {})) as typeof fetchGraphql);
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(fetchGraphql).mockReset();
});

describe("group trade history acceptance", () => {
  it("A2 has everyone's and the visitor's tabs, newest first, one row per group prediction with who, when, questions, events and collateral", async () => {
    renderHistory();
    expect(screen.getByRole("tab", { name: /all trades/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /my trades/i })).toBeInTheDocument();

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(4));
    const rows = screen.getAllByRole("listitem");
    const texts = rows.map((row) => row.textContent ?? "");

    // newest first: the visitor's entry (block 100), the externals (97, 93), the other wallet's entry (90)
    const mine = texts[0]!;
    expect(mine).toContain("You");
    expect(mine).toContain("2 questions · 2 directors");
    expect(mine).toContain("~4 sDAI");
    expect(mine).toMatch(/ago|just now|min|sec/i);

    const other = texts[3]!;
    expect(other).not.toContain("You");
    expect(other.toLowerCase()).toContain(OTHER_WALLET.slice(0, 6));
    expect(other).toContain("1 question · 1 director");
    expect(other).toContain("~0.5 sDAI");
    expect(other).toMatch(/ago|just now|min|sec/i);

    await userEvent.click(screen.getByRole("tab", { name: /my trades/i }));
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    const only = screen.getByRole("listitem").textContent ?? "";
    expect(only).toContain("You");
    expect(only).toContain("2 questions · 2 directors");
    expect(only).toContain("~4 sDAI");
  });

  it("A3 pressing a row opens a popup with each question's events' prices before and after and collateral", async () => {
    const rows = await renderedRows(4);
    await userEvent.click(within(rows[0]!).getByRole("button"));

    const dialog = await screen.findByRole("dialog");
    const first = within(dialog).getByRole("region", { name: "Who directs Dune 3?" });
    const second = within(dialog).getByRole("region", { name: "Who wins Best Picture?" });
    // each question's UP moved from 0.4 to 0.5
    for (const [region, event, tx] of [
      [first, "Greta Gerwig", TX_1],
      [second, "Denis Villeneuve", TX_2],
    ] as const) {
      expect(region.textContent).toContain("~2 sDAI");
      expect(region.textContent).toContain(event);
      expect(region.textContent).toContain("200 $M → 250 $M");
      expect(within(region).getByRole("link", { name: /view transaction/i }).getAttribute("href")).toContain(tx);
    }
  });

  it("A4 swaps straight through a member's pools appear, one row per transaction", async () => {
    const rows = await renderedRows(4);
    const texts = rows.map((row) => row.textContent ?? "");

    const externals = texts.filter((text) => text.includes("External"));
    expect(externals).toHaveLength(2);
    // the two swaps of one transaction read as one row
    expect(texts[1]).toContain("External");
    expect(texts[1]).toContain("~2 sDAI");
    expect(texts[2]).toContain("External");
    expect(texts[2]).toContain("~1 sDAI");
  });
});

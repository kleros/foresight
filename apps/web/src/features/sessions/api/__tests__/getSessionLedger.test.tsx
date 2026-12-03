import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { DocumentNode, OperationDefinitionNode } from "graphql";
import type { Address } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { fetchSessionLedger, useSessionLedger } from "../getSessionLedger";
import { refreshSessionAfterTrade, useSessionStats } from "../getSessionStats";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
const graphqlMock = vi.mocked(fetchGraphql);

const WAD = 10n ** 18n;
const SESSION = "13";
const WALLET = "0x1504B0346A0A31C28CFBDEAB3F5EC896C2BE4FF2" as Address;
const UP = "0x00000000000000000000000000000000000000aa";

const queryName = (document: DocumentNode) =>
  document.definitions.find((d): d is OperationDefinitionNode => d.kind === "OperationDefinition")?.name?.value;

const stats = (volume: bigint) => ({
  Prediction: [{ executor: { owner: "0x1" } }],
  directSwaps: [],
  senderlessSwaps: [],
  Pool: [
    {
      id: "0xp1",
      childMarket_id: "0xc1",
      outcomeToken: UP,
      underlyingToken: "0x81",
      outcomeIndex: 1,
      underlyingPerOutcome: String(WAD / 2n),
      volumeUnderlying: String(volume),
      volumeOutcome: "0",
    },
  ],
});

describe("fetchSessionLedger", () => {
  beforeEach(() => graphqlMock.mockReset());

  it("asks for the lowercase wallet, sums each token under its lowercase address, and adds up the cost", async () => {
    graphqlMock.mockResolvedValue({
      SessionMove: [
        { token: UP.toUpperCase().replace("0X", "0x"), amount: String(3n * WAD), cost: String(2n * WAD) },
        { token: UP, amount: String(-WAD), cost: "0" },
        { token: "0xBB", amount: "5", cost: String(WAD) },
      ],
    });

    expect(await fetchSessionLedger(SESSION, WALLET)).toEqual({
      splitCost: 3n * WAD,
      balances: { [UP]: 2n * WAD, "0xbb": 5n },
    });
    expect(graphqlMock.mock.calls[0]![1]).toEqual({ sessionId: SESSION, account: WALLET.toLowerCase() });
  });

  it("never charges below zero, as a merge or a liquidity deposit releases cost", async () => {
    graphqlMock.mockResolvedValue({ SessionMove: [{ token: UP, amount: "0", cost: String(-WAD) }] });

    expect((await fetchSessionLedger(SESSION, WALLET)).splitCost).toBe(0n);
  });
});

describe.each(["amount", "cost"])("useSessionLedger with invalid %s", (field) => {
  beforeEach(() => graphqlMock.mockReset());

  it.each([
    ["an empty string", ""],
    ["whitespace", " \t\n"],
    ["a padded string", " 1 "],
    ["a trailing newline", "1\n"],
    ["false", false],
    ["true", true],
    ["null", null],
    ["a missing value", undefined],
    ["a JSON number", 1],
    ["a fractional string", "1.5"],
    ["a hexadecimal string", "0x10"],
    ["an exponent string", "1e3"],
  ])("reports %s as unavailable instead of publishing a ledger", async (_label, value) => {
    graphqlMock.mockResolvedValue({
      SessionMove: [{ token: UP, amount: String(3n * WAD), cost: String(WAD), [field]: value }],
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSessionLedger(SESSION, WALLET), { wrapper });

    await waitFor(() => expect(result.current.isFetched).toBe(true));

    expect(result.current.status).toBe("error");
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBeInstanceOf(Error);
  });
});

describe("useSessionLedger through the refresh after a trade", () => {
  const POLL_MS = 5_000;
  let indexed = false;

  beforeEach(() => {
    vi.useFakeTimers();
    indexed = false;
    graphqlMock.mockReset();
    graphqlMock.mockImplementation(async (document) => {
      if (queryName(document) === "SessionStats") return stats(indexed ? 30n * WAD : 10n * WAD);
      return {
        SessionMove: indexed ? [{ token: UP, amount: String(20n * WAD), cost: String(10n * WAD) }] : [],
      };
    });
  });

  afterEach(() => vi.useRealTimers());

  it("rereads the ledger once the trade reaches the indexer, so cost and holdings update", async () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => ({ ledger: useSessionLedger(SESSION, WALLET), stats: useSessionStats(SESSION) }),
      { wrapper },
    );
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(result.current.ledger.data).toEqual({ splitCost: 0n, balances: {} });

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    indexed = true;
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 10));

    expect(result.current.ledger.data).toEqual({ splitCost: 10n * WAD, balances: { [UP]: 20n * WAD } });
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 13));
    await done;
  });
});

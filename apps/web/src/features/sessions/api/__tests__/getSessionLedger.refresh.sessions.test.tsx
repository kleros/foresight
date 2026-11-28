import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { Address } from "viem";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { useSessionLedger } from "../getSessionLedger";
import { refreshSessionAfterTrade, useSessionStats } from "../getSessionStats";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));

const SESSION = "61";
const WALLET = "0x00000000000000000000000000000000000000C2" as Address;
const WAD = 10n ** 18n;
const POLL_MS = 5_000;

/** The indexer before and after it holds the trade: one split of 10 and a swap of 1 underlying. */
const indexer = { traded: false, ledgerReads: 0 };

const statsAnswer = () => ({
  Prediction: indexer.traded ? [{ executor: { owner: "0xc1" } }] : [],
  directSwaps: [],
  senderlessSwaps: [],
  Pool: [
    {
      id: "0xp1",
      childMarket_id: "0xc1",
      outcomeToken: "0xf1",
      underlyingToken: "0x81",
      outcomeIndex: 1,
      underlyingPerOutcome: null,
      volumeUnderlying: indexer.traded ? String(WAD) : "0",
      volumeOutcome: "0",
    },
  ],
});

const ledgerAnswer = () => {
  indexer.ledgerReads++;
  return {
    SessionMove: indexer.traded
      ? [{ token: "0x81", amount: String(10n * WAD), cost: String(10n * WAD), transactionHash: "0x01" }]
      : [],
    Redeem: [],
  };
};

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  Object.assign(indexer, { traded: false, ledgerReads: 0 });
  vi.mocked(fetchGraphql).mockImplementation((async (_: unknown, variables: { account?: string }) =>
    variables.account === undefined ? statsAnswer() : ledgerAnswer()) as typeof fetchGraphql);
});

afterEach(() => {
  client.clear();
  vi.useRealTimers();
});

it("reads a group member's ledger again once the post-trade refresh sees the trade indexed", async () => {
  const { result } = renderHook(
    () => ({ stats: useSessionStats(SESSION), ledger: useSessionLedger(SESSION, WALLET) }),
    {
      wrapper,
    },
  );
  await advance(1);
  expect(result.current.ledger.data).toEqual({ splitCost: 0n, balances: {} });
  expect(indexer.ledgerReads).toBe(1);

  const done = refreshSessionAfterTrade(client, SESSION);
  await advance(POLL_MS);
  indexer.traded = true;
  await advance(POLL_MS);
  await advance(1);

  expect(result.current.stats.data?.volumeUnderlying).toBe(WAD);
  expect(indexer.ledgerReads).toBeGreaterThan(1);
  expect(result.current.ledger.data).toEqual({ splitCost: 10n * WAD, balances: { "0x81": 10n * WAD } });

  await advance(POLL_MS * 12);
  await done;
});

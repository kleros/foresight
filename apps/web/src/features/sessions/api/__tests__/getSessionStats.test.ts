import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { toSessionStats } from "../../utils/toSessionStats";
import { sessionChartKey } from "../getSessionChart";
import { sessionLedgerPrefix } from "../getSessionLedger";
import { refreshSessionAfterTrade, sessionStatsKey } from "../getSessionStats";
import { sessionTradesKey } from "../getSessionTrades";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));

const SESSION = "session-1";
const POLL_MS = 5_000;

const served = (traders: number, volume: number, notional = 0, directSwappers: string[] = []) => ({
  Prediction: Array.from({ length: traders }, (_, i) => ({ executor: { owner: `0x${i}` } })),
  directSwaps: directSwappers.map((sender) => ({ sender })),
  senderlessSwaps: [],
  Pool: [
    {
      id: "pool",
      childMarket: { id: "0xc1" },
      childMarket_id: "0xc1",
      outcomeToken: "0xf1",
      underlyingToken: "0x81",
      outcomeIndex: 1,
      outcomeIsToken0: false,
      underlyingPerOutcome: null,
      volumeUnderlying: String(volume),
      volumeOutcome: String(notional),
    },
  ],
});

describe("refreshSessionAfterTrade", () => {
  let queryClient: QueryClient;
  let invalidations: { key: unknown; reads: number }[];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(fetchGraphql).mockReset();
    queryClient = new QueryClient();
    invalidations = [];
    vi.spyOn(queryClient, "invalidateQueries").mockImplementation(async (filters) => {
      invalidations.push({ key: filters?.queryKey, reads: vi.mocked(fetchGraphql).mock.calls.length });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const serveInOrder = (...responses: ReturnType<typeof served>[]) => {
    let read = 0;
    vi.mocked(fetchGraphql).mockImplementation(async () => responses[Math.min(read++, responses.length - 1)]!);
  };
  const keysInvalidated = () => invalidations.map((i) => JSON.stringify(i.key));
  const settle = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it("invalidates nothing while the indexer still serves the pre-trade stats", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    serveInOrder(served(1, 10));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS * 3);

    expect(invalidations).toEqual([]);
    await settle(POLL_MS * 20);
    await done;
  });

  it("invalidates the chart and the stats once the indexer serves the trade", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    serveInOrder(served(1, 10), served(1, 10), served(2, 30));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS * 2);
    expect(invalidations).toEqual([]);
    await settle(POLL_MS);

    expect(keysInvalidated()).toEqual(
      expect.arrayContaining([JSON.stringify(sessionChartKey(SESSION)), JSON.stringify(sessionStatsKey(SESSION))]),
    );
    await settle(POLL_MS * 20);
    await done;
  });

  it("invalidates when only the volume moves, as when a returning trader predicts again", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    serveInOrder(served(1, 10), served(1, 30));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS);
    expect(invalidations).toEqual([]);
    await settle(POLL_MS);

    expect(keysInvalidated()).toEqual(
      expect.arrayContaining([JSON.stringify(sessionChartKey(SESSION)), JSON.stringify(sessionStatsKey(SESSION))]),
    );
    await settle(POLL_MS * 20);
    await done;
  });

  it("invalidates when only the trader count moves, as when the volume is not indexed yet", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    serveInOrder(served(1, 10), served(2, 10));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS);
    expect(invalidations).toEqual([]);
    await settle(POLL_MS);

    expect(keysInvalidated()).toEqual(
      expect.arrayContaining([JSON.stringify(sessionChartKey(SESSION)), JSON.stringify(sessionStatsKey(SESSION))]),
    );
    await settle(POLL_MS * 20);
    await done;
  });

  it("invalidates when a direct swapper joins the trader count", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    serveInOrder(served(1, 10), served(1, 10, 0, ["0xd1"]));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS);
    expect(invalidations).toEqual([]);
    await settle(POLL_MS);

    expect(keysInvalidated()).toEqual(
      expect.arrayContaining([JSON.stringify(sessionChartKey(SESSION)), JSON.stringify(sessionStatsKey(SESSION))]),
    );
    await settle(POLL_MS * 20);
    await done;
  });

  it("keeps watching past someone else's trade so this prediction is still refreshed once indexed", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    serveInOrder(served(2, 20), served(2, 20), served(2, 30));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS * 20);
    await done;

    const lastReadWithTrade = 3;
    expect(Math.max(...invalidations.map((i) => i.reads))).toBeGreaterThanOrEqual(lastReadWithTrade);
    const afterOwnTrade = invalidations.filter((i) => i.reads >= lastReadWithTrade).map((i) => JSON.stringify(i.key));
    expect(afterOwnTrade).toEqual(
      expect.arrayContaining([JSON.stringify(sessionChartKey(SESSION)), JSON.stringify(sessionStatsKey(SESSION))]),
    );
  });

  it("invalidates when only the notional volume moves", async () => {
    serveInOrder(served(1, 10, 40), served(1, 10, 40), served(1, 10, 60));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS * 2);
    const beforeMove = invalidations.length;
    await settle(POLL_MS);

    expect(invalidations.slice(beforeMove).map((i) => JSON.stringify(i.key))).toEqual(
      expect.arrayContaining([JSON.stringify(sessionChartKey(SESSION)), JSON.stringify(sessionStatsKey(SESSION))]),
    );
    await settle(POLL_MS * 20);
    await done;
  });

  it("refreshes when the page had no stats cached yet", async () => {
    serveInOrder(served(1, 10));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS);

    expect(keysInvalidated()).toContain(JSON.stringify(sessionStatsKey(SESSION)));
    await settle(POLL_MS * 20);
    await done;
  });

  it("still refreshes the chart, stats, trades and ledgers once the attempts run out without the indexer moving", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    serveInOrder(served(1, 10));

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS * 20);
    await done;

    expect(keysInvalidated()).toEqual([
      JSON.stringify(sessionChartKey(SESSION)),
      JSON.stringify(sessionStatsKey(SESSION)),
      JSON.stringify(sessionTradesKey(SESSION)),
      JSON.stringify(sessionLedgerPrefix(SESSION)),
    ]);
  });

  it("keeps polling through a failed read", async () => {
    queryClient.setQueryData(sessionStatsKey(SESSION), toSessionStats(served(1, 10)));
    let read = 0;
    vi.mocked(fetchGraphql).mockImplementation(async () => {
      if (read++ === 0) throw new Error("indexer down");
      return served(2, 30);
    });

    const done = refreshSessionAfterTrade(queryClient, SESSION);
    await settle(POLL_MS * 2);

    expect(keysInvalidated()).toContain(JSON.stringify(sessionStatsKey(SESSION)));
    await settle(POLL_MS * 20);
    await done;
  });
});

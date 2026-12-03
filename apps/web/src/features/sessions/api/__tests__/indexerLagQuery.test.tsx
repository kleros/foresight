import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { publicClient } from "@/lib/web3/public-client";

import { useIndexerBehind } from "../getIndexerLag";
import { useIndexerLagUnread } from "../indexerLagQuery";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: { getBlockNumber: vi.fn() } }));

const useBoth = () => ({ behind: useIndexerBehind(), unread: useIndexerLagUnread() });

function renderBoth(client = newClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(useBoth, { wrapper });
}

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe("a failed indexer-lag read", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(publicClient.getBlockNumber).mockResolvedValue(100n);
  });

  it("still counts as behind and is told apart from a lagging indexer", async () => {
    vi.mocked(fetchGraphql).mockRejectedValue(new Error("chain_metadata unavailable"));
    const { result } = renderBoth();

    await waitFor(() => expect(result.current).toEqual({ behind: true, unread: true }));
  });

  it("is not reported after a read that no hook started, and clears once a read succeeds", async () => {
    vi.mocked(fetchGraphql).mockRejectedValueOnce(new Error("chain_metadata unavailable"));
    vi.mocked(fetchGraphql).mockResolvedValue({
      chain_metadata: [{ latest_processed_block: 100, block_height: 100 }],
    });
    const client = newClient();
    const { result } = renderBoth(client);
    await waitFor(() => expect(result.current.unread).toBe(true));

    await client.invalidateQueries();
    await waitFor(() => expect(result.current).toEqual({ behind: false, unread: false }));
    const calls = vi.mocked(fetchGraphql).mock.calls.length;

    await client.invalidateQueries();
    await waitFor(() => expect(vi.mocked(fetchGraphql).mock.calls.length).toBeGreaterThan(calls));
    expect(result.current).toEqual({ behind: false, unread: false });
  });

  it("is not reported while the indexer is read and lagging", async () => {
    vi.mocked(fetchGraphql).mockResolvedValue({
      chain_metadata: [{ latest_processed_block: 10, block_height: 100 }],
    });
    const { result } = renderBoth();

    await waitFor(() => expect(result.current).toEqual({ behind: true, unread: false }));
  });
});

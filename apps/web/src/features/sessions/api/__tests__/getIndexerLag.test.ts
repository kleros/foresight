import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { publicClient } from "@/lib/web3/public-client";

import { fetchIndexerBehind, INDEXER_LAG_BLOCKS } from "../getIndexerLag";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: { getBlockNumber: vi.fn() } }));

const at = (head: bigint, processed: number | null, height: number | null = null) => {
  vi.mocked(publicClient.getBlockNumber).mockResolvedValue(head);
  vi.mocked(fetchGraphql).mockResolvedValue({
    chain_metadata: [{ latest_processed_block: processed, block_height: height }],
  } as never);
};

describe("whether the indexer trails the chain", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is current within the allowed lag", () => {
    at(100n, 100 - INDEXER_LAG_BLOCKS);
    return expect(fetchIndexerBehind()).resolves.toBe(false);
  });

  it("is behind past the allowed lag", () => {
    at(100n, 100 - INDEXER_LAG_BLOCKS - 1);
    return expect(fetchIndexerBehind()).resolves.toBe(true);
  });

  it("counts the indexer's own height where the node's head lags it", () => {
    at(90n, 95, 100);
    return expect(fetchIndexerBehind()).resolves.toBe(true);
  });

  it("is behind where it reports no progress", () => {
    at(100n, null);
    return expect(fetchIndexerBehind()).resolves.toBe(true);
  });
});

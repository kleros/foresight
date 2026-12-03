import { useQuery } from "@tanstack/react-query";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";
import { publicClient } from "@/lib/web3/public-client";

import { indexerBehindKey } from "./indexerLagQuery";

const INDEXER_HEIGHT = graphql(`
  query IndexerHeight {
    chain_metadata {
      latest_processed_block
      block_height
    }
  }
`);

/** Blocks the indexer may trail the chain by while what it serves still counts as current. */
export const INDEXER_LAG_BLOCKS = 2;

const POLL_MS = 4_000;

/** True when the indexer has processed fewer blocks than the higher of the node's head and its own reported height. */
export async function fetchIndexerBehind(): Promise<boolean> {
  const [result, head] = await Promise.all([
    fetchGraphql(INDEXER_HEIGHT, {}),
    publicClient.getBlockNumber({ cacheTime: 0 }),
  ]);
  const chain = result.chain_metadata[0];
  if (chain?.latest_processed_block == null) return true;
  const top = Math.max(Number(head), chain.block_height ?? 0);
  return top - chain.latest_processed_block > INDEXER_LAG_BLOCKS;
}

/** Whether the indexer trails the chain; undefined until read, true where it could not be read (`useIndexerLagUnread`). */
export function useIndexerBehind(): boolean | undefined {
  const query = useQuery({
    queryKey: indexerBehindKey,
    queryFn: fetchIndexerBehind,
    refetchInterval: POLL_MS,
    staleTime: 0,
  });
  return query.isError ? true : query.data;
}

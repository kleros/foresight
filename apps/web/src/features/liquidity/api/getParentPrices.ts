"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { formatEther, isAddressEqual, parseAbi, zeroAddress, type Address, type PublicClient } from "viem";

import { STALE_TIME } from "@/lib/query";
import { priceFromSqrtPriceX96 } from "@/lib/swap/tickMath";
import { publicClient } from "@/lib/web3/public-client";

import { liquidityKeyPrefix } from "./getLiquidityPools";
import { LIQUIDITY_ALLOW_LIST } from "../oracle/allowlist";
import type { LiquiditySession } from "../types";

const FACTORY_ABI = parseAbi(["function poolByPair(address tokenA, address tokenB) view returns (address)"]);
const POOL_ABI = parseAbi([
  "function globalState() view returns (uint160 price, int24 tick, uint16 fee, uint16 timepointIndex, uint8 communityFeeToken0, uint8 communityFeeToken1, bool unlocked)",
  "function liquidity() view returns (uint128)",
]);

/** A parent outcome's pool against the collateral, as it stands. */
export interface ParentPrice {
  outcomeIndex: number;
  /** Collateral per outcome token; null where the pair has no pool or the pool has no price. */
  price: number | null;
  /** In-range liquidity; 0 where there is no pool. */
  liquidity: bigint;
}

/** Collateral per outcome token; Algebra orders a pool's tokens by address, token0 the lower. */
function outcomePrice(sqrtPriceX96: bigint, outcome: Address, collateral: Address): number | null {
  const priceWad = priceFromSqrtPriceX96(sqrtPriceX96, BigInt(outcome) < BigInt(collateral));
  return priceWad > 0n ? Number(formatEther(priceWad)) : null;
}

/** Each parent outcome's price, from its pool with the collateral on the allow list's factory (L5). */
export async function fetchParentPrices(client: PublicClient, session: LiquiditySession): Promise<ParentPrice[]> {
  const list = LIQUIDITY_ALLOW_LIST[session.chainId];
  if (!list) throw new Error(`No liquidity allow list for chain ${session.chainId}.`);
  const outcomes = session.branches.map((branch) => branch.outcome);
  const pools = await client.multicall({
    contracts: outcomes.map((outcome) => ({
      address: list.algebraFactory,
      abi: FACTORY_ABI,
      functionName: "poolByPair" as const,
      args: [outcome, session.collateral] as const,
    })),
    allowFailure: false,
    batchSize: 0,
  });
  const existing = pools.flatMap((pool, outcomeIndex) =>
    isAddressEqual(pool, zeroAddress) ? [] : [{ pool, outcomeIndex }],
  );
  const options = { allowFailure: false, batchSize: 0 } as const;
  const [states, liquidities] = await Promise.all([
    client.multicall({
      ...options,
      contracts: existing.map(({ pool }) => ({ address: pool, abi: POOL_ABI, functionName: "globalState" as const })),
    }),
    client.multicall({
      ...options,
      contracts: existing.map(({ pool }) => ({ address: pool, abi: POOL_ABI, functionName: "liquidity" as const })),
    }),
  ]);

  const prices: ParentPrice[] = outcomes.map((_, outcomeIndex) => ({ outcomeIndex, price: null, liquidity: 0n }));
  existing.forEach(({ outcomeIndex }, position) => {
    const [sqrtPriceX96] = states[position]!;
    prices[outcomeIndex] = {
      outcomeIndex,
      price: sqrtPriceX96 === 0n ? null : outcomePrice(sqrtPriceX96, outcomes[outcomeIndex]!, session.collateral),
      liquidity: liquidities[position]!,
    };
  });
  return prices;
}

export function useParentPrices(session: LiquiditySession | undefined) {
  return useQuery({
    queryKey: [...liquidityKeyPrefix, "parent-prices", session?.chainId, session?.parentMarket.toLowerCase()],
    queryFn: session ? () => fetchParentPrices(publicClient, session) : skipToken,
    staleTime: STALE_TIME.live,
  });
}

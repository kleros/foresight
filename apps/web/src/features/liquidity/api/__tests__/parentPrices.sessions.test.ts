import { createElement, type ReactNode } from "react";

import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { zeroAddress, type Address, type PublicClient } from "viem";
import { describe, expect, it, vi } from "vitest";

import { makeQueryClient } from "@/lib/query";

const current = vi.hoisted(() => ({ client: undefined as unknown as PublicClient }));
vi.mock("@/lib/web3/public-client", () => ({
  get publicClient() {
    return current.client;
  },
}));

import { LIQUIDITY_ALLOW_LIST } from "../../oracle/allowlist";
import type { LiquiditySession } from "../../types";
import { fetchParentPrices, useParentPrices } from "../getParentPrices";

const Q96 = 2n ** 96n;
const at = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
/** Sorts above every outcome token below, so each outcome is token0 of its pool. */
const HIGH_COLLATERAL = at(0xfff0);
/** Sorts below every outcome token, so each outcome is token1. */
const LOW_COLLATERAL = at(0x1);

const session = (collateral: Address, outcomes: Address[]): LiquiditySession => ({
  chainId: 100,
  parentMarket: at(0xabc),
  collateral,
  parentInvalid: at(0xdead),
  branches: outcomes.map((outcome, index) => ({
    childMarket: at(0x100 + index),
    outcome,
    upToken: at(0x200 + index),
    downToken: at(0x300 + index),
    invalidToken: at(0x400 + index),
  })),
});

type Call = { address: Address; functionName: string; args?: readonly unknown[] };

/** A chain whose factory knows `pools` by outcome token, each with its sqrt price and liquidity. */
function chain(pools: Map<Address, { pool: Address; sqrtPriceX96: bigint; liquidity: bigint }>) {
  const byPool = new Map([...pools.values()].map((each) => [each.pool, each]));
  return {
    multicall: async ({ contracts }: { contracts: Call[] }) =>
      contracts.map((call) => {
        if (call.functionName === "poolByPair") {
          expect(call.address).toBe(LIQUIDITY_ALLOW_LIST[100]!.algebraFactory);
          return pools.get(call.args![0] as Address)?.pool ?? zeroAddress;
        }
        const pool = byPool.get(call.address)!;
        return call.functionName === "globalState" ? [pool.sqrtPriceX96, 0, 0, 0, 0, 0, true] : pool.liquidity;
      }),
  } as unknown as PublicClient;
}

/** sqrt(price) in Q64.96, for a token1-per-token0 price that is a perfect square ratio. */
const sqrtOf = (numerator: bigint, denominator: bigint) => (Q96 * numerator) / denominator;

describe("fetchParentPrices", () => {
  const outcomes = [at(0x10), at(0x11), at(0x12)];

  it("reads an outcome that is token0 as token1 per token0, and one that is token1 as its inverse", async () => {
    const pools = new Map(
      outcomes.map((outcome, index) => [
        outcome,
        { pool: at(0x900 + index), sqrtPriceX96: sqrtOf(1n, 2n), liquidity: 7n },
      ]),
    );

    const asToken0 = await fetchParentPrices(chain(pools), session(HIGH_COLLATERAL, outcomes));
    const asToken1 = await fetchParentPrices(chain(pools), session(LOW_COLLATERAL, outcomes));

    for (const row of asToken0) expect(row.price).toBeCloseTo(0.25, 12);
    for (const row of asToken1) expect(row.price).toBeCloseTo(4, 12);
    expect(asToken0.map((row) => row.liquidity)).toEqual([7n, 7n, 7n]);
  });

  it("keeps each price under its own outcome index where a pool is missing mid-list", async () => {
    const pools = new Map([
      [outcomes[0]!, { pool: at(0x900), sqrtPriceX96: sqrtOf(1n, 2n), liquidity: 1n }],
      [outcomes[2]!, { pool: at(0x902), sqrtPriceX96: sqrtOf(1n, 4n), liquidity: 0n }],
    ] as [Address, { pool: Address; sqrtPriceX96: bigint; liquidity: bigint }][]);

    const rows = await fetchParentPrices(chain(pools), session(HIGH_COLLATERAL, outcomes));

    expect(rows.map(({ outcomeIndex, liquidity }) => ({ outcomeIndex, liquidity }))).toEqual([
      { outcomeIndex: 0, liquidity: 1n },
      { outcomeIndex: 1, liquidity: 0n },
      { outcomeIndex: 2, liquidity: 0n },
    ]);
    expect(rows[0]!.price).toBeCloseTo(0.25, 12);
    expect(rows[1]!.price).toBeNull();
    expect(rows[2]!.price).toBeCloseTo(1 / 16, 12);
  });

  it("gives no price for a pool created without one", async () => {
    const pools = new Map([[outcomes[0]!, { pool: at(0x900), sqrtPriceX96: 0n, liquidity: 0n }]]);

    expect(
      (await fetchParentPrices(chain(pools), session(HIGH_COLLATERAL, outcomes.slice(0, 1))))[0]!.price,
    ).toBeNull();
  });
});

describe("useParentPrices", () => {
  it("keeps each session's prices when both parents share a query client", async () => {
    const first = session(HIGH_COLLATERAL, [at(0x10), at(0x11)]);
    const second = { ...session(HIGH_COLLATERAL, [at(0x20), at(0x21)]), parentMarket: at(0xdef) };
    current.client = chain(
      new Map([
        [at(0x10), { pool: at(0x900), sqrtPriceX96: sqrtOf(1n, 2n), liquidity: 11n }],
        [at(0x11), { pool: at(0x901), sqrtPriceX96: sqrtOf(1n, 4n), liquidity: 12n }],
        [at(0x20), { pool: at(0x902), sqrtPriceX96: sqrtOf(1n, 4n), liquidity: 21n }],
        [at(0x21), { pool: at(0x903), sqrtPriceX96: sqrtOf(1n, 2n), liquidity: 22n }],
      ]),
    );
    const client = makeQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    const firstHook = renderHook(() => useParentPrices(first), { wrapper });
    const firstPrices = [
      { outcomeIndex: 0, price: 0.25, liquidity: 11n },
      { outcomeIndex: 1, price: 0.0625, liquidity: 12n },
    ];
    await waitFor(() => expect(firstHook.result.current.data).toEqual(firstPrices));

    const secondHook = renderHook(() => useParentPrices(second), { wrapper });

    await waitFor(() =>
      expect(secondHook.result.current.data).toEqual([
        { outcomeIndex: 0, price: 0.0625, liquidity: 21n },
        { outcomeIndex: 1, price: 0.25, liquidity: 22n },
      ]),
    );
    expect(firstHook.result.current.data).toEqual(firstPrices);
  });
});

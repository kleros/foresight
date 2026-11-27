// @vitest-environment node
import { isAddressEqual, zeroAddress, type Address, type PublicClient } from "viem";
import { describe, expect, it, vi } from "vitest";

import { LIQUIDITY_ALLOW_LIST } from "../../oracle/allowlist";
import type { LiquiditySession } from "../../types";
import { fetchParentPrices } from "../getLiquidityPools";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

/** The group page's decision prices: each parent outcome's pool against sDAI, as an Algebra pool prices it. */

const WAD = 10n ** 18n;
const Q96 = 2n ** 96n;
const at = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;

const SDAI = at(0x5000);
/** Below sDAI's address, so token0 of its pool; the other above it, so token1. */
const LOW = at(0x10);
const HIGH = at(0x9000);
const MISSING = at(0x20);
const UNPRICED = at(0x30);

type Contract = { functionName: string; args?: readonly unknown[]; address: Address };

function chain(pools: Record<string, { sqrtPriceX96: bigint; liquidity: bigint }>) {
  /** A distinct pool address per outcome. */
  const poolOf = (args: readonly unknown[]) => at(0xa0000 + Number(BigInt(args[0] as Address)));
  const client = {
    multicall: vi.fn(async ({ contracts: calls }: { contracts: Contract[] }) => {
      return calls.map((call) => {
        if (call.functionName === "poolByPair") {
          expect(isAddressEqual(call.address, LIQUIDITY_ALLOW_LIST[100]!.algebraFactory)).toBe(true);
          expect(call.args?.[1]).toBe(SDAI);
          const outcome = (call.args![0] as Address).toLowerCase();
          return outcome in pools ? poolOf(call.args!) : zeroAddress;
        }
        const outcome = Object.keys(pools).find((each) => isAddressEqual(poolOf([each]), call.address))!;
        const pool = pools[outcome]!;
        if (call.functionName === "globalState") return [pool.sqrtPriceX96, 0, 0, 0, 0, 0, true];
        if (call.functionName === "liquidity") return pool.liquidity;
        return 60;
      });
    }),
  };
  return { client: client as unknown as PublicClient };
}

const session = (outcomes: Address[]): LiquiditySession => ({
  chainId: 100,
  parentMarket: at(1),
  collateral: SDAI,
  parentInvalid: at(2),
  branches: outcomes.map((outcome, index) => ({
    childMarket: at(0x100 + index),
    outcome,
    upToken: at(0x200 + index),
    downToken: at(0x300 + index),
    invalidToken: at(0x400 + index),
  })),
});

describe("fetchParentPrices", () => {
  it("reads sDAI per outcome token whichever side of the pool the outcome is", async () => {
    const { client } = chain({
      [LOW.toLowerCase()]: { sqrtPriceX96: Q96 / 2n, liquidity: WAD },
      [HIGH.toLowerCase()]: { sqrtPriceX96: Q96 * 2n, liquidity: 7n },
    });

    expect(await fetchParentPrices(client, session([LOW, HIGH]))).toEqual([
      { priceWad: WAD / 4n, liquidity: WAD },
      { priceWad: WAD / 4n, liquidity: 7n },
    ]);
  });

  it("gives null where the outcome has no pool or its pool has no price, and zero liquidity for an empty pool", async () => {
    const { client } = chain({
      [UNPRICED.toLowerCase()]: { sqrtPriceX96: 0n, liquidity: 0n },
      [LOW.toLowerCase()]: { sqrtPriceX96: Q96, liquidity: 0n },
    });

    expect(await fetchParentPrices(client, session([MISSING, UNPRICED, LOW]))).toEqual([
      null,
      null,
      { priceWad: WAD, liquidity: 0n },
    ]);
  });
});

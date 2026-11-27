import { gnosis } from "@foresight/contracts";
import { isAddressEqual, type Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";

import type { LiquiditySession } from "../../types";
import { fetchParentPrices } from "../getLiquidityPools";
import { at, branchTokens, createChain, LIST, Q96, sortPair } from "./support/chain";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

const WAD = 10n ** 18n;
const S_DAI: Address = gnosis.savingsXDaiAddress[100];

/** Parent outcomes 0 and 2 sort below sDAI, so each is its pool's token0; outcome 1 sorts above it. */
const OUTCOMES = [at("81"), at("c9"), at("83")];

function sessionOn(chain: ReturnType<typeof createChain>): LiquiditySession {
  return {
    chainId: 100,
    parentMarket: chain.parentMarket,
    collateral: S_DAI,
    parentInvalid: chain.parentInvalid,
    branches: OUTCOMES.map((outcome, index) => ({ ...branchTokens(index + 1), outcome })),
  };
}

describe("fetchParentPrices", () => {
  it("reads each parent outcome's price in sDAI per outcome token, whichever way round its pool's tokens sit", async () => {
    const chain = createChain(3);
    expect(BigInt(OUTCOMES[0]!) < BigInt(S_DAI) && BigInt(OUTCOMES[1]!) > BigInt(S_DAI)).toBe(true);
    // 0.25 sDAI per outcome token: token1 per token0 is 1/4 with the outcome as token0, 4 with it as token1
    chain.setPool(OUTCOMES[0]!, S_DAI, { sqrtPriceX96: Q96 / 2n, liquidity: 7n * WAD, tickSpacing: 60 });
    chain.setPool(OUTCOMES[1]!, S_DAI, { sqrtPriceX96: 2n * Q96, liquidity: WAD, tickSpacing: 60 });

    const prices = await fetchParentPrices(chain.client, sessionOn(chain));

    expect(prices).toEqual([{ priceWad: WAD / 4n, liquidity: 7n * WAD }, { priceWad: WAD / 4n, liquidity: WAD }, null]);
  });

  it("gives an initialized pool with no in-range liquidity its price and zero liquidity", async () => {
    const chain = createChain(3);
    chain.setPool(OUTCOMES[2]!, S_DAI, { sqrtPriceX96: Q96, liquidity: 0n, tickSpacing: 60 });

    const prices = await fetchParentPrices(chain.client, sessionOn(chain));

    expect(prices[2]).toEqual({ priceWad: WAD, liquidity: 0n });
  });

  it("finds each pool through poolByPair on the allow list's factory, pairing each outcome with sDAI only", async () => {
    const chain = createChain(3);

    await fetchParentPrices(chain.client, sessionOn(chain));

    const asked = chain.calls.filter((call) => call.functionName === "poolByPair");
    expect(asked.every((call) => isAddressEqual(call.to, LIST.algebraFactory))).toBe(true);
    expect(asked.map((call) => sortPair(...(call.args as [Address, Address])).join("|")).sort()).toEqual(
      OUTCOMES.map((outcome) => sortPair(outcome, S_DAI).join("|")).sort(),
    );
    expect(fetchGraphql).not.toHaveBeenCalled();
  });
});

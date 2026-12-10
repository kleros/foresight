import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import { branch, owner, session } from "../../flow/__tests__/support/session";
import { planSeed } from "../../flow/plan";
import { TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES } from "../../oracle/tolerances";
import type { SeedInput, SessionPools } from "../../types";
import { useLiquiditySeed } from "../useLiquiditySeed";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

const WAD = 10n ** 18n;
const CHAIN_TIME = 1_900_000_000n;
const TRADE_WALLET: Address = "0x00000000000000000000000000000000000000c7";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

/** A market of `count` branches whose pools are all still to create. */
function poolsToCreate(count: number): SessionPools {
  const tokens = session(Array.from({ length: count }, (_, index) => branch(index + 1)));
  return {
    session: tokens,
    branches: tokens.branches.map(() => ({ up: { status: "missing" }, down: { status: "missing" } })),
  };
}

function seedFor(
  pools: SessionPools,
  { tradeWallet = false, stored }: { tradeWallet?: boolean; stored?: SeedInput } = {},
) {
  return renderHook(
    () =>
      useLiquiditySeed({
        pools,
        owner,
        names: pools.branches.map((_, index) => `Candidate ${index + 1}`),
        balances: {
          branches: pools.branches.map(() => ({ outcome: 0n, up: 0n, down: 0n, invalid: 0n })),
          parentInvalid: 0n,
          collateral: 1_000n * WAD,
          native: 1_000n * WAD,
        },
        chainTime: CHAIN_TIME,
        closed: false,
        form: { total: "10", collateral: "sDAI", depths: [], prices: [], tradeWallet },
        tradeWallet: { data: { predicted: TRADE_WALLET, deployed: TRADE_WALLET }, error: null },
        stored,
      }),
    { wrapper },
  ).result.current;
}

const signatures = (pools: SessionPools) =>
  planSeed({
    session: pools.session,
    owner,
    total: 10n * WAD,
    collateral: "sDAI",
    chainTime: CHAIN_TIME,
    branches: pools.branches.map((branchPools) => ({ depth: 10n * WAD, upPriceBps: 5_000n, pools: branchPools })),
  }).steps.length;

describe("useLiquiditySeed suggesting the trade wallet", () => {
  it("suggests it at once for a seed above the threshold whose pool creations overflow one atomic batch", () => {
    const pools = poolsToCreate(3);
    expect(signatures(pools)).toBeGreaterThan(TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES);

    expect(seedFor(pools).suggestsTradeWallet).toBe(true);
  });

  it("does not suggest it for a seed at or under the threshold", () => {
    const pools = poolsToCreate(2);
    expect(signatures(pools)).toBeLessThanOrEqual(TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES);

    expect(seedFor(pools).suggestsTradeWallet).toBe(false);
  });

  it("does not suggest it with the trade wallet ticked", () => {
    expect(seedFor(poolsToCreate(3), { tradeWallet: true }).suggestsTradeWallet).toBe(false);
  });

  it("does not suggest it for a held run, which already signs what it stored", () => {
    const pools = poolsToCreate(3);
    const stored: SeedInput = {
      session: pools.session,
      owner,
      total: 10n * WAD,
      collateral: "sDAI",
      chainTime: CHAIN_TIME,
      branches: pools.branches.map((branchPools) => ({ depth: 10n * WAD, upPriceBps: 5_000n, pools: branchPools })),
    };

    expect(seedFor(pools, { stored }).suggestsTradeWallet).toBe(false);
  });
});

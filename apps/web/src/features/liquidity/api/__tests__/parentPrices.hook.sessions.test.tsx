import type { ReactNode } from "react";

import { gnosis } from "@foresight/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import type { LiquiditySession } from "../../types";
import { useParentPrices } from "../getLiquidityPools";
import { at, branchTokens, createChain, Q96 } from "./support/chain";

const current = vi.hoisted(() => ({ chain: undefined as unknown as { client: unknown } }));
vi.mock("@/lib/web3/public-client", () => ({
  get publicClient() {
    return current.chain.client;
  },
}));

const WAD = 10n ** 18n;
const S_DAI: Address = gnosis.savingsXDaiAddress[100];

const sessionOf = (parentMarket: Address, outcome: Address): LiquiditySession => ({
  chainId: 100,
  parentMarket,
  collateral: S_DAI,
  parentInvalid: at("b9"),
  branches: [{ ...branchTokens(1), outcome }],
});

describe("useParentPrices", () => {
  it("reads each session's own prices under one query client", async () => {
    const chain = createChain(1);
    current.chain = chain;
    const morning = sessionOf(at("b0"), at("81"));
    const evening = sessionOf(at("b1"), at("82"));
    chain.setPool(at("81"), S_DAI, { sqrtPriceX96: Q96 / 2n, liquidity: WAD, tickSpacing: 60 });
    chain.setPool(at("82"), S_DAI, { sqrtPriceX96: Q96, liquidity: 0n, tickSpacing: 60 });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const first = renderHook(() => useParentPrices(morning), { wrapper });
    await waitFor(() => expect(first.result.current.data).toEqual([{ priceWad: WAD / 4n, liquidity: WAD }]));
    const second = renderHook(() => useParentPrices(evening), { wrapper });
    await waitFor(() => expect(second.result.current.data).toEqual([{ priceWad: WAD, liquidity: 0n }]));
  });

  it("reads nothing until the session's tokens are read", () => {
    current.chain = createChain(1);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useParentPrices(undefined), { wrapper });

    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
  });
});

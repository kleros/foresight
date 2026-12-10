"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { getConnectorClient } from "@wagmi/core";
import type { Address } from "viem";
import { useAccount } from "wagmi";

import { reportsAtomicBatching } from "@/lib/web3/walletAnswers";

import { DEFAULT_CHAIN_ID } from "@/config/chains";

import { liquidityKeyPrefix } from "./getLiquidityPools";

export const ATOMIC_BATCHING_REREAD_MS = 2_000;

const wagmiConfig = () => import("@/lib/web3/wagmi").then((module) => module.wagmiConfig);

/** Whether `account`'s connected wallet batches atomically on the app's chain; read only while `enabled`. */
export function useAtomicBatching(account: Address | undefined, enabled: boolean) {
  const { connector, isConnected } = useAccount();
  return useQuery({
    queryKey: [...liquidityKeyPrefix, "atomicBatching", connector?.uid, account?.toLowerCase(), DEFAULT_CHAIN_ID],
    queryFn:
      account && connector && isConnected && enabled
        ? () =>
            reportsAtomicBatching(
              {
                request: async (args) =>
                  (
                    await getConnectorClient(await wagmiConfig(), {
                      connector,
                      account,
                      chainId: DEFAULT_CHAIN_ID,
                      assertChainId: false,
                    })
                  ).request(args as never),
              },
              account,
              DEFAULT_CHAIN_ID,
            )
        : skipToken,
    refetchInterval: (query) => (query.state.status === "error" ? ATOMIC_BATCHING_REREAD_MS : false),
  });
}

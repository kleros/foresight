"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { getConnectorClient } from "@wagmi/core";
import type { Address } from "viem";

import { DEFAULT_CHAIN_ID } from "@/config/chains";

import { liquidityKeyPrefix } from "./getLiquidityPools";
import { atomicReady } from "../run/driver";

const wagmiConfig = () => import("@/lib/web3/wagmi").then((module) => module.wagmiConfig);

/** Whether `account`'s wallet batches atomically on the app's chain; read only while `enabled`. */
export function useAtomicBatching(account: Address | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...liquidityKeyPrefix, "atomicBatching", account?.toLowerCase(), DEFAULT_CHAIN_ID],
    queryFn:
      account && enabled
        ? () =>
            atomicReady(
              {
                request: async (args) =>
                  (await getConnectorClient(await wagmiConfig(), { account, chainId: DEFAULT_CHAIN_ID })).request(
                    args as never,
                  ),
              },
              account,
              DEFAULT_CHAIN_ID,
            )
        : skipToken,
  });
}

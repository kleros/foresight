"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";
import { RealisedPnlDocument } from "@/lib/graphql/generated/graphql";
import { STALE_TIME } from "@/lib/query";

import { routerCounterparties, sessionTradesKey } from "./getSessionTrades";
import { toPredictions } from "../utils/toSessionTrades";

const WALLET_TRADES = graphql(`
  query WalletTrades($sessionId: String!, $executor: String!, $tokens: [String!]!, $routers: [String!]!) {
    Prediction(
      where: { childMarket: { session_id: { _eq: $sessionId } }, executor_id: { _eq: $executor } }
      order_by: [{ blockNumber: desc }, { transactionHash: desc }, { executor_id: asc }, { childMarket_id: asc }]
    ) {
      transactionHash
      blockNumber
      timestamp
      childMarket_id
      childMarket {
        downToken
        upToken
      }
      executor_id
      executor {
        owner
      }
      downDelta
      upDelta
      downBalance
      upBalance
      downSwapUnderlying
      downSwapTokens
      upSwapUnderlying
      upSwapTokens
      downAvgPrice
      upAvgPrice
      downPriceBefore
      downPriceAfter
      upPriceBefore
      upPriceAfter
    }
    Swap(
      where: { childMarket: { session_id: { _eq: $sessionId } }, executor_id: { _eq: $executor } }
      order_by: [{ logIndex: asc }]
    ) {
      transactionHash
      executor_id
      childMarket_id
      logIndex
      outcomeAmount
      underlyingAmount
      pool {
        outcomeIndex
      }
    }
    Transfer(where: { executor_id: { _eq: $executor }, token: { _in: $tokens }, counterparty: { _in: $routers } }) {
      id
      transactionHash
      executor_id
      token
      amount
    }
    Position(where: { executor_id: { _eq: $executor }, token: { _in: $tokens } }) {
      token
      balance
    }
  }
`);

/**
 * Every prediction one trade wallet made in the session, newest first, and its balance of each of `tokens`
 * keyed by lowercase address, read together so the two describe the same indexed block.
 */
export function useWalletTrades(sessionId: string | undefined, executor: Address | undefined, tokens: Address[]) {
  return useQuery({
    // under the session's trades key, so whatever refreshes the trades refreshes this too
    queryKey: [...sessionTradesKey(sessionId), "wallet", executor, tokens],
    queryFn:
      sessionId && executor
        ? async () => {
            const [result, ledger] = await Promise.all([
              fetchGraphql(WALLET_TRADES, {
                sessionId,
                executor: executor.toLowerCase(),
                tokens: tokens.map((token) => token.toLowerCase()),
                routers: routerCounterparties(),
              }),
              fetchGraphql(RealisedPnlDocument, { sessionId, account: executor.toLowerCase() }),
            ]);
            const netCost = ledger.SessionMove.reduce((sum, move) => sum + BigInt(move.cost), 0n);
            const sessionBalances: Record<string, bigint> = {};
            for (const move of ledger.SessionMove) {
              const token = move.token.toLowerCase();
              sessionBalances[token] = (sessionBalances[token] ?? 0n) + BigInt(move.amount);
            }
            return {
              trades: toPredictions(result.Prediction, result.Swap, result.Transfer),
              ledger: { splitCost: netCost > 0n ? netCost : 0n, balances: sessionBalances },
              balances: Object.fromEntries(
                result.Position.map((row) => [row.token.toLowerCase(), BigInt(row.balance)]),
              ) as Record<string, bigint>,
            };
          }
        : skipToken,
    staleTime: STALE_TIME.live,
  });
}

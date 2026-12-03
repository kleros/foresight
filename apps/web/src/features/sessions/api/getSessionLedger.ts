"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";
import { STALE_TIME } from "@/lib/query";

import { sessionTradesKey } from "./getSessionTrades";

const SESSION_LEDGER = graphql(`
  query SessionLedger($sessionId: String!, $account: String!) {
    SessionMove(where: { session_id: { _eq: $sessionId }, account: { _eq: $account } }) {
      token
      amount
      cost
    }
  }
`);

/** A trade wallet's holdings and cost in one session, as the indexer credits them to it. */
export interface SessionLedger {
  /** sDAI the wallet's splits put into the session, never below zero. */
  splitCost: bigint;
  /** Wei of each session token, keyed by lowercase address. */
  balances: Record<string, bigint>;
}

/** Under the session's trades key, so the refresh after a trade rereads the ledger too. */
export const sessionLedgerKey = (sessionId: string | undefined, account: Address | undefined) =>
  [...sessionTradesKey(sessionId), "ledger", account?.toLowerCase()] as const;

function ledgerInteger(value: unknown, field: "amount" | "cost"): bigint {
  if (typeof value !== "string" || !/^-?\d+$/.test(value)) {
    throw new Error(`Invalid session ledger ${field}`);
  }
  return BigInt(value);
}

export async function fetchSessionLedger(sessionId: string, account: Address): Promise<SessionLedger> {
  const { SessionMove } = await fetchGraphql(SESSION_LEDGER, { sessionId, account: account.toLowerCase() });
  const balances: Record<string, bigint> = {};
  let cost = 0n;
  for (const move of SessionMove) {
    const token = move.token.toLowerCase();
    balances[token] = (balances[token] ?? 0n) + ledgerInteger(move.amount, "amount");
    cost += ledgerInteger(move.cost, "cost");
  }
  return { splitCost: cost < 0n ? 0n : cost, balances };
}

/** @param account the trade wallet, deployed or not: one never deployed has moved nothing. */
export function useSessionLedger(sessionId: string | undefined, account: Address | undefined) {
  return useQuery({
    queryKey: sessionLedgerKey(sessionId, account),
    queryFn: sessionId && account ? () => fetchSessionLedger(sessionId, account) : skipToken,
    staleTime: STALE_TIME.live,
  });
}

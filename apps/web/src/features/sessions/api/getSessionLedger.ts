"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { RealisedPnlDocument } from "@/lib/graphql/generated/graphql";
import { STALE_TIME } from "@/lib/query";

/** A trade wallet's moves credited to one session: its split cost and token balances, in wei. */
export interface SessionLedger {
  /** Collateral split in, less collateral merged out; never below zero. */
  splitCost: bigint;
  /** Keyed by lowercase token address. */
  balances: Record<string, bigint>;
}

/** Matches every trade wallet's ledger in the session. */
export const sessionLedgerPrefix = (sessionId?: string) => ["session-ledger", sessionId] as const;

const sessionLedgerKey = (sessionId?: string, executor?: Address) =>
  [...sessionLedgerPrefix(sessionId), executor?.toLowerCase()] as const;

async function fetchSessionLedger(sessionId: string, executor: Address): Promise<SessionLedger> {
  const { SessionMove } = await fetchGraphql(RealisedPnlDocument, { sessionId, account: executor.toLowerCase() });
  const cost = SessionMove.reduce((sum, move) => sum + BigInt(move.cost), 0n);
  const balances: Record<string, bigint> = {};
  for (const move of SessionMove) {
    const token = move.token.toLowerCase();
    balances[token] = (balances[token] ?? 0n) + BigInt(move.amount);
  }
  return { splitCost: cost > 0n ? cost : 0n, balances };
}

export function useSessionLedger(sessionId: string | undefined, executor: Address | undefined) {
  return useQuery({
    queryKey: sessionLedgerKey(sessionId, executor),
    queryFn: sessionId && executor ? () => fetchSessionLedger(sessionId, executor) : skipToken,
    staleTime: STALE_TIME.live,
  });
}

import type { Address } from "viem";

import type { SessionLedger } from "../api/getSessionLedger";
import type { SessionOption, SessionPool } from "../types";

const WAD = 10n ** 18n;

/** A trade wallet's open figures in one session, in wei of the session's underlying. */
export interface SessionPortfolio {
  cost: bigint;
  /** Held tokens marked at spot: a parent outcome token at one underlying, UP and DOWN at their pool's price. */
  positions: bigint;
  pnl: bigint;
  /** An option holds a side with no positive pool price; its value and its share of the cost are left out. */
  partial: boolean;
}

type Valued = Pick<SessionOption, "market" | "upToken" | "downToken" | "underlyingToken">;

/**
 * Each sDAI a split puts in mints one parent outcome token of every option, so each option costs the split's sDAI
 * in its own underlying.
 */
export function sessionPortfolio(
  options: readonly Valued[],
  pools: readonly SessionPool[],
  ledger: SessionLedger,
): SessionPortfolio {
  const held = (token: Address | null) => (token ? (ledger.balances[token.toLowerCase()] ?? 0n) : 0n);
  const result: SessionPortfolio = { cost: 0n, positions: 0n, pnl: 0n, partial: false };

  for (const option of options) {
    const market = option.market.toLowerCase();
    const spot = (side: SessionPool["side"]) =>
      pools.find((pool) => pool.market === market && pool.side === side)?.underlyingPerOutcome ?? null;
    let value = held(option.underlyingToken);
    let priced = true;
    for (const { amount, price } of [
      { amount: held(option.upToken), price: spot("UP") },
      { amount: held(option.downToken), price: spot("DOWN") },
    ]) {
      if (amount === 0n) continue;
      if (price === null || price <= 0n) priced = false;
      else value += (amount * price) / WAD;
    }
    if (!priced) {
      result.partial = true;
      continue;
    }
    result.cost += ledger.splitCost;
    result.positions += value;
  }
  result.pnl = result.positions - result.cost;
  return result;
}

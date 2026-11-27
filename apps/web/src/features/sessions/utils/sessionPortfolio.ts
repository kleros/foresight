import type { Address } from "viem";

import type { SessionDetail, SessionPool } from "../types";

export interface SessionPortfolio {
  /** The session's underlying wei, with unavailable options excluded. */
  cost: bigint;
  positions: bigint;
  pnl: bigint;
  partial: boolean;
}

export function sessionPortfolio(
  session: Pick<SessionDetail, "options">,
  pools: SessionPool[],
  ledger: { splitCost: bigint; balances: Record<string, bigint> },
): SessionPortfolio {
  const held = (token: Address | null) => (token ? (ledger.balances[token.toLowerCase()] ?? 0n) : 0n);
  return session.options.reduce<SessionPortfolio>(
    (sum, option) => {
      const up = held(option.upToken);
      const down = held(option.downToken);
      const spot = (side: "UP" | "DOWN") =>
        pools.find((pool) => pool.market === option.market.toLowerCase() && pool.side === side)?.underlyingPerOutcome;
      const upSpot = spot("UP");
      const downSpot = spot("DOWN");
      if ((up !== 0n && upSpot == null) || (down !== 0n && downSpot == null)) return { ...sum, partial: true };

      const value = held(option.underlyingToken) + (up * (upSpot ?? 0n) + down * (downSpot ?? 0n)) / 10n ** 18n;
      // Each sDAI split mints one parent token per option, so its underlying cost contributes once per option.
      return {
        cost: sum.cost + ledger.splitCost,
        positions: sum.positions + value,
        pnl: sum.pnl + value - ledger.splitCost,
        partial: sum.partial,
      };
    },
    { cost: 0n, positions: 0n, pnl: 0n, partial: false },
  );
}

// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Address } from "viem";
import { expect, it } from "vitest";

import type { SessionPool } from "../../types";
import { groupAmounts } from "../sessionGroup";
import { sessionPortfolio } from "../sessionPortfolio";
import { groupOption, groupSession } from "./groupFixtures";

interface ChildRow {
  id: Address;
  session_id: string;
  parentOutcomeIndex: string;
  upToken: Address;
  downToken: Address;
  invalidToken: Address;
  underlyingToken: Address;
  pools: { id: Address; outcomeIndex: number; underlyingPerOutcome: string }[];
}

interface MoveRow {
  account: string;
  session_id: string;
  token: string;
  amount: string;
  cost: string;
}

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../__fixtures__/devcon", name), "utf8")) as T;

it("values trader 0x5e7b…9fd1's recorded session ledgers at -5.33 sDAI through the production portfolio calculation", () => {
  const trader = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1";
  const wallets = new Set(
    read<{ id: string; owner: string }[]>("execs.json")
      .filter((row) => row.owner.toLowerCase() === trader)
      .map((row) => row.id.toLowerCase()),
  );
  const children = read<{ ChildMarket: ChildRow[] }>("live.json").ChildMarket;
  const moves = read<MoveRow[]>("moves.json");
  const members = ["13", "14", "15"].map((id) => {
    const options = children.filter((child) => child.session_id === id);
    const session = groupSession(id, options.length, {
      options: options.map((child) => ({
        ...groupOption(id, Number(child.parentOutcomeIndex)),
        market: child.id,
        upToken: child.upToken,
        downToken: child.downToken,
        invalidToken: child.invalidToken,
        underlyingToken: child.underlyingToken,
      })),
    });
    const pools: SessionPool[] = options.flatMap((child) =>
      child.pools.map((pool) => ({
        id: pool.id,
        market: child.id,
        side: pool.outcomeIndex === 1 ? "UP" : "DOWN",
        outcomeToken: pool.outcomeIndex === 1 ? child.upToken : child.downToken,
        underlyingToken: child.underlyingToken,
        underlyingPerOutcome: BigInt(pool.underlyingPerOutcome),
        volumeUnderlying: 0n,
        volumeOutcome: 0n,
      })),
    );
    const ownMoves = moves.filter((move) => move.session_id === id && wallets.has(move.account.toLowerCase()));
    const balances: Record<string, bigint> = {};
    for (const move of ownMoves) {
      const token = move.token.toLowerCase();
      balances[token] = (balances[token] ?? 0n) + BigInt(move.amount);
    }
    const portfolio = sessionPortfolio(session, pools, {
      splitCost: ownMoves.reduce((sum, move) => sum + BigInt(move.cost), 0n),
      balances,
    });
    expect(portfolio.partial).toBe(false);
    return { session, ...portfolio, volume: 0n, notional: 0n };
  });

  expect(members.map((member) => groupAmounts([member]).pnl.toFixed(2))).toEqual(["-4.35", "-0.58", "-0.40"]);
  const totals = groupAmounts(members);
  expect(totals.pnl.toFixed(2)).toBe("-5.33");
  expect(totals.cost.toFixed(2)).toBe("152.80");
  expect(totals.positions.toFixed(2)).toBe("147.47");
});

it.each(["UP", "DOWN"] as const)(
  "leaves out an option whose held %s token has no pool price, and marks the portfolio partial",
  (unpriced) => {
    const WAD = 10n ** 18n;
    const session = groupSession("71", 2);
    const [priced, held] = session.options as [(typeof session.options)[0], (typeof session.options)[0]];
    const pool = (option: typeof priced, side: "UP" | "DOWN"): SessionPool => ({
      id: `0x${side === "UP" ? "a" : "b"}${option.outcomeIndex}`.padEnd(42, "0") as Address,
      market: option.market.toLowerCase() as Address,
      side,
      outcomeToken: (side === "UP" ? option.upToken : option.downToken)!,
      underlyingToken: option.underlyingToken!,
      underlyingPerOutcome: WAD / 2n,
      volumeUnderlying: 0n,
      volumeOutcome: 0n,
    });
    const pools = [pool(priced, "UP"), pool(priced, "DOWN"), pool(held, unpriced === "UP" ? "DOWN" : "UP")];
    const heldToken = (unpriced === "UP" ? held.upToken : held.downToken)!.toLowerCase();

    const portfolio = sessionPortfolio(session, pools, {
      splitCost: 4n * WAD,
      balances: { [priced.upToken!.toLowerCase()]: 2n * WAD, [heldToken]: 4n * WAD },
    });

    expect(portfolio).toEqual({ cost: 4n * WAD, positions: WAD, pnl: WAD - 4n * WAD, partial: true });
  },
);

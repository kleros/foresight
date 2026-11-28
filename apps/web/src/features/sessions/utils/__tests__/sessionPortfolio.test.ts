// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { getAddress, type Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { executorAddress } from "@/lib/trade-executor/executor";

import { tradeExecutorFactoryAddress } from "@/config/contracts";

import { fetchSessionLedger, type SessionLedger } from "../../api/getSessionLedger";
import type { SessionOption, SessionPool } from "../../types";
import { groupAmounts } from "../sessionGroup";
import { sessionPortfolio } from "../sessionPortfolio";
import { groupOption, groupSession } from "./groupFixtures";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
const graphqlMock = vi.mocked(fetchGraphql);

const WAD = 10n ** 18n;

type ChildRow = {
  id: string;
  session_id: string;
  parentOutcomeIndex: string;
  upToken: string;
  downToken: string;
  underlyingToken: string;
  pools: { id: string; outcomeIndex: number; underlyingPerOutcome: string | null }[];
};
type MoveRow = { account: string; session_id: string; token: string; amount: string; cost: string };

const FIXTURE_DIR = path.resolve(import.meta.dirname, "../../__fixtures__/devcon");
const read = <T>(file: string): T => JSON.parse(readFileSync(path.join(FIXTURE_DIR, file), "utf8")) as T;
const TRADER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;

/** As the session page reads them: options and pools checksummed where the chain or the indexer may hand them so. */
function devconSession(sessionId: string) {
  const children = read<{ ChildMarket: ChildRow[] }>("live.json").ChildMarket.filter(
    (child) => child.session_id === sessionId,
  );
  const options: SessionOption[] = children
    .map((child) => ({
      ...groupOption(sessionId, Number(child.parentOutcomeIndex)),
      market: getAddress(child.id),
      upToken: getAddress(child.upToken),
      downToken: getAddress(child.downToken),
      underlyingToken: getAddress(child.underlyingToken),
    }))
    .sort((a, b) => a.outcomeIndex - b.outcomeIndex);
  const pools: SessionPool[] = children.flatMap((child) =>
    child.pools.map((pool) => ({
      id: pool.id.toLowerCase() as Address,
      market: child.id.toLowerCase() as Address,
      side: pool.outcomeIndex === 1 ? ("UP" as const) : ("DOWN" as const),
      outcomeToken: (pool.outcomeIndex === 1 ? child.upToken : child.downToken).toLowerCase() as Address,
      underlyingToken: child.underlyingToken.toLowerCase() as Address,
      underlyingPerOutcome: pool.underlyingPerOutcome === null ? null : BigInt(pool.underlyingPerOutcome),
      volumeUnderlying: 0n,
      volumeOutcome: 0n,
    })),
  );
  return { session: groupSession(sessionId, children.length, { options }), pools };
}

beforeEach(() => graphqlMock.mockReset());

describe("the group page's valuation of trader 0x5e7b…9fd1 across Devcon sessions 13 / 14 / 15", () => {
  const moves = read<MoveRow[]>("moves.json");
  const factory = tradeExecutorFactoryAddress(100)!;
  const wallet = executorAddress(factory, TRADER).toLowerCase();

  it("reads the trade wallet the recorded moves belong to", () => {
    expect(read<{ id: string; owner: string }[]>("execs.json").find((each) => each.owner === TRADER)?.id).toBe(wallet);
  });

  async function memberOf(sessionId: string) {
    graphqlMock.mockResolvedValueOnce({
      SessionMove: moves.filter((move) => move.session_id === sessionId && move.account === wallet),
    });
    const { session, pools } = devconSession(sessionId);
    const ledger = await fetchSessionLedger(sessionId, getAddress(wallet));
    const portfolio = sessionPortfolio(session.options, pools, ledger);
    return { portfolio, member: { session, volume: 0n, notional: 0n, ...portfolio } };
  }

  it("shows −4.35 / −0.58 / −0.40 per session and −5.33 sDAI for the group", async () => {
    const members = [await memberOf("13"), await memberOf("14"), await memberOf("15")];

    expect(members.map(({ portfolio }) => portfolio.partial)).toEqual([false, false, false]);
    expect(members.map(({ member }) => Number(groupAmounts([member]).pnl.toFixed(2)))).toEqual([-4.35, -0.58, -0.4]);
    const totals = groupAmounts(members.map(({ member }) => member));
    expect(totals.pnl.toFixed(2)).toBe("-5.33");
    expect(totals.cost.toFixed(2)).toBe("152.80");
  });
});

describe("sessionPortfolio", () => {
  const option = groupOption("71", 0);
  const checksummed = {
    ...option,
    market: getAddress(option.market),
    upToken: getAddress(option.upToken!),
    downToken: getAddress(option.downToken!),
    underlyingToken: getAddress(option.underlyingToken!),
  };
  const pool = (side: "UP" | "DOWN", underlyingPerOutcome: bigint | null): SessionPool => ({
    id: `0x${side === "UP" ? "a" : "b"}${"0".repeat(39)}` as Address,
    market: option.market.toLowerCase() as Address,
    side,
    outcomeToken: (side === "UP" ? option.upToken : option.downToken)!,
    underlyingToken: option.underlyingToken!,
    underlyingPerOutcome,
    volumeUnderlying: 0n,
    volumeOutcome: 0n,
  });
  const ledger = (up: bigint, down: bigint, underlying = 0n): SessionLedger => ({
    splitCost: 10n * WAD,
    balances: {
      [option.upToken!.toLowerCase()]: up,
      [option.downToken!.toLowerCase()]: down,
      [option.underlyingToken!.toLowerCase()]: underlying,
    },
  });

  it("values a checksummed option's tokens off lowercase balances and pool markets", () => {
    const result = sessionPortfolio(
      [checksummed],
      [pool("UP", WAD / 2n), pool("DOWN", WAD / 4n)],
      ledger(4n * WAD, 8n * WAD, WAD),
    );

    expect(result).toEqual({ cost: 10n * WAD, positions: 2n * WAD + 2n * WAD + WAD, pnl: -5n * WAD, partial: false });
  });

  for (const side of ["UP", "DOWN"] as const) {
    for (const price of [0n, -WAD, null]) {
      it(`leaves out an option holding ${side} at a pool price of ${price}, with its cost, and marks it partial`, () => {
        const pools = [pool("UP", side === "UP" ? price : WAD), pool("DOWN", side === "DOWN" ? price : WAD)];

        expect(sessionPortfolio([checksummed], pools, ledger(WAD, WAD, WAD))).toEqual({
          cost: 0n,
          positions: 0n,
          pnl: 0n,
          partial: true,
        });
      });
    }
  }

  it("values an option whose unheld side has no price", () => {
    const result = sessionPortfolio([checksummed], [pool("UP", WAD)], ledger(WAD, 0n));

    expect(result).toEqual({ cost: 10n * WAD, positions: WAD, pnl: -9n * WAD, partial: false });
  });
});

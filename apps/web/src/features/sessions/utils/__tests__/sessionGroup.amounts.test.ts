// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { SessionDetail } from "../../types";
import { collateralVolume } from "../collateralVolume";
import { groupAmounts, type GroupSession, type MemberAmounts } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

/**
 * Acceptance A1 of issue 2026-11-26-foresight-session-groups-2-group-page: P&L, cost, volume, notional and
 * positions are computed per session, converted to sDAI, then summed.
 */

const WAD = 10n ** 18n;
const FIELDS = ["cost", "pnl", "volume", "notional", "positions"] as const;

const member = (session: GroupSession, amounts: Partial<Omit<MemberAmounts, "session">>): MemberAmounts => ({
  session,
  cost: 0n,
  pnl: 0n,
  volume: 0n,
  notional: 0n,
  positions: 0n,
  ...amounts,
});

const same = (underlying: bigint) => ({
  cost: underlying,
  pnl: underlying,
  volume: underlying,
  notional: underlying,
  positions: underlying,
});

/** The per-session conversion the session page already uses, as the oracle for one member. */
const perSession = (session: GroupSession, underlying: bigint) =>
  collateralVolume(session as unknown as SessionDetail, underlying)!;

describe("groupAmounts on a 5 / 10 / 4 group", () => {
  const members = [groupSession("31", 5), groupSession("32", 10), groupSession("33", 4)];

  it("shows 55 sDAI for 100 underlying per session, in every figure", () => {
    const totals = groupAmounts(members.map((session) => member(session, same(100n * WAD))));

    for (const field of FIELDS) expect(totals[field], field).toBeCloseTo(55, 9);
  });

  it("converts each figure on its own, at each member's own outcome count", () => {
    const totals = groupAmounts([
      member(members[0]!, { cost: 100n * WAD, volume: 50n * WAD }),
      member(members[1]!, { pnl: -100n * WAD, notional: 30n * WAD }),
      member(members[2]!, { positions: 100n * WAD, volume: 8n * WAD }),
    ]);

    expect(totals.cost).toBeCloseTo(20, 9);
    expect(totals.pnl).toBeCloseTo(-10, 9);
    expect(totals.volume).toBeCloseTo(10 + 2, 9);
    expect(totals.notional).toBeCloseTo(3, 9);
    expect(totals.positions).toBeCloseTo(25, 9);
  });

  it("is not the pooled underlying over any single outcome count", () => {
    const { pnl } = groupAmounts(members.map((session) => member(session, { pnl: 100n * WAD })));

    for (const outcomes of [5, 10, 4, 19]) expect(pnl).not.toBeCloseTo(300 / outcomes, 2);
  });
});

const amount = fc.bigInt({ min: -(10n ** 24n), max: 10n ** 24n });
const memberArb = fc
  .record({ id: fc.integer({ min: 1, max: 999 }), outcomeCount: fc.integer({ min: 2, max: 40 }), amount })
  .map(({ id, outcomeCount, amount }) => member(groupSession(String(id), outcomeCount), same(amount)));
/** Members of one group: distinct sessions. */
const membersArb = (minLength: number) =>
  fc.uniqueArray(memberArb, { minLength, maxLength: 6, selector: (each) => each.session.id });

describe("groupAmounts, properties", () => {
  it("equals the sum of each member's own per-session conversion", () => {
    fc.assert(
      fc.property(membersArb(1), (members) => {
        const expected = members.reduce((sum, each) => sum + perSession(each.session, each.pnl), 0);
        const totals = groupAmounts(members);
        for (const field of FIELDS) expect(totals[field]).toBeCloseTo(expected, 6);
      }),
    );
  });

  it("does not depend on member order", () => {
    fc.assert(
      fc.property(membersArb(2), (members) => {
        expect(groupAmounts([...members].reverse()).pnl).toBeCloseTo(groupAmounts(members).pnl, 6);
      }),
    );
  });

  it("scales a member's contribution by the inverse of its own outcome count only", () => {
    fc.assert(
      fc.property(memberArb, fc.integer({ min: 2, max: 40 }), (other, outcomeCount) => {
        const base = groupAmounts([other]).pnl;
        const added = member(groupSession("1000", outcomeCount), { pnl: BigInt(outcomeCount) * WAD });
        expect(groupAmounts([other, added]).pnl - base).toBeCloseTo(1, 6);
      }),
    );
  });
});

/** Recorded from indexer f4792e4: Devcon sessions 13 / 14 / 15. */
const FIXTURE_DIR = path.resolve(import.meta.dirname, "../../__fixtures__/devcon");
const TRADER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1";

type ChildMarketRow = {
  session_id: string;
  upToken: string;
  downToken: string;
  underlyingToken: string;
  pools: { outcomeIndex: number; underlyingPerOutcome: string }[];
};
type MoveRow = { account: string; session_id: string; cost: string };

const read = <T>(file: string): T => JSON.parse(readFileSync(path.join(FIXTURE_DIR, file), "utf8")) as T;

/**
 * The trader's figures in one session, in its own underlying: parent tokens count one each, UP and DOWN at their
 * pool's spot, and the sDAI split cost is N underlying per sDAI, as one sDAI mints one of each of N outcomes.
 */
function traderMember(sessionId: string, executors: Set<string>, moves: MoveRow[]): MemberAmounts {
  const children = read<{ ChildMarket: ChildMarketRow[] }>("live.json").ChildMarket.filter(
    (child) => child.session_id === sessionId,
  );
  const spot = new Map<string, bigint>();
  for (const child of children) {
    spot.set(child.underlyingToken.toLowerCase(), WAD);
    for (const pool of child.pools) {
      const token = pool.outcomeIndex === 1 ? child.upToken : child.downToken;
      spot.set(token.toLowerCase(), BigInt(pool.underlyingPerOutcome));
    }
  }
  const balances = read<Record<string, string>>(`bal_${sessionId}.json`);
  const positions = Object.entries(balances).reduce((sum, [token, balance]) => {
    const price = spot.get(token.toLowerCase());
    return price === undefined ? sum : sum + (BigInt(balance) * price) / WAD;
  }, 0n);
  const splitCost = moves
    .filter((move) => move.session_id === sessionId && executors.has(move.account.toLowerCase()))
    .reduce((sum, move) => sum + BigInt(move.cost), 0n);
  const cost = splitCost * BigInt(children.length);

  return member(groupSession(sessionId, children.length), { cost, positions, pnl: positions - cost });
}

describe("groupAmounts on trader 0x5e7b…9fd1 across Devcon sessions 13 / 14 / 15", () => {
  const executors = new Set(
    read<{ id: string; owner: string }[]>("execs.json")
      .filter((executor) => executor.owner.toLowerCase() === TRADER)
      .map((executor) => executor.id.toLowerCase()),
  );
  const moves = read<MoveRow[]>("moves.json");
  const members = ["13", "14", "15"].map((id) => traderMember(id, executors, moves));

  it("reads 27 / 24 / 24 events", () => {
    expect(members.map(({ session }) => session.outcomeCount)).toEqual([27, 24, 24]);
  });

  it("shows −4.35 / −0.58 / −0.40 per session", () => {
    expect(members.map((each) => Number(groupAmounts([each]).pnl.toFixed(2)))).toEqual([-4.35, -0.58, -0.4]);
  });

  it("shows −5.33 sDAI for the group, not a pooled sum over one outcome count", () => {
    const { pnl, cost } = groupAmounts(members);

    expect(pnl.toFixed(2)).toBe("-5.33");
    expect(cost.toFixed(2)).toBe("152.80");
    for (const wrong of [-16.33, 0.73, -103.67]) expect(pnl).not.toBeCloseTo(wrong, 1);
  });
});

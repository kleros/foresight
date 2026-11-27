// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { ParentResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionResults } from "@/features/resolution/utils/sessionResults";

import { groupRows, type GroupRow, type GroupRowsMember, type GroupSession } from "../sessionGroup";
import { groupOption, groupSession } from "./groupFixtures";

/**
 * Acceptance A2 of issue 2026-11-26-foresight-session-groups-2-group-page: every row carries its session and its
 * own outcome index; a resolved or INVALID member does not change another member's rows.
 */

const OPEN: ParentResolution = { resolved: false };

/** The parent's INVALID slot is its own outcome count: options first, then INVALID. */
const invalidParent = (outcomeCount: number): ParentResolution => ({
  resolved: true,
  invalid: true,
  winningOutcomes: [],
  payoutNumerators: [...Array.from({ length: outcomeCount }, () => 0n), 1n],
  payoutDenominator: 1n,
});

const resolvedParent = (outcomeCount: number, winner: number): ParentResolution => ({
  resolved: true,
  invalid: false,
  winningOutcomes: [winner],
  payoutNumerators: [...Array.from({ length: outcomeCount }, (_, index) => (index === winner ? 1n : 0n)), 0n],
  payoutDenominator: 1n,
});

const sessionA = groupSession("41", 3);
const sessionB = groupSession("42", 2);
const sessionC = groupSession("43", 4);

const withParent = (session: GroupSession, parent: ParentResolution): GroupRowsMember => ({
  session,
  resolution: { parent, children: {} },
});

const rowsOf = (rows: GroupRow[], sessionId: string) => rows.filter((row) => row.sessionId === sessionId);

function groupWithB(parentB: ParentResolution) {
  return groupRows([withParent(sessionA, OPEN), withParent(sessionB, parentB), withParent(sessionC, OPEN)]);
}

describe("groupRows with one member INVALID and two open", () => {
  const invalidB = () => groupWithB(invalidParent(sessionB.outcomeCount));

  it("lists every event of every member once", () => {
    const rows = invalidB();
    expect(rows).toHaveLength(3 + 2 + 4);
    const keys = rows.map((row) => `${row.sessionId}:${row.outcomeIndex}`);
    expect(new Set(keys).size).toBe(rows.length);
  });

  it("gives each row its own session and its index among that session's outcomes", () => {
    const rows = invalidB();
    for (const session of [sessionA, sessionB, sessionC]) {
      const own = rowsOf(rows, session.id);
      expect(own.map((row) => row.outcomeIndex).sort((a, b) => a - b)).toEqual(
        session.options.map((option) => option.outcomeIndex),
      );
      for (const row of own) {
        expect(row.option).toEqual(session.options[row.outcomeIndex]);
      }
    }
  });

  it("reads the INVALID member's rows as INVALID, as its own session page would", () => {
    const rows = invalidB();
    const alone = sessionResults(invalidParent(sessionB.outcomeCount), {}, sessionB.options)!;
    for (const row of rowsOf(rows, sessionB.id)) {
      expect(row.result).toEqual(alone.options[row.option.market.toLowerCase()]);
      expect(row.result?.kind).toBe("invalid");
    }
  });

  it("leaves the open members' rows without a result", () => {
    const rows = invalidB();
    for (const row of [...rowsOf(rows, sessionA.id), ...rowsOf(rows, sessionC.id)]) {
      expect(row.result).toBeUndefined();
    }
  });
});

describe("groupRows keeps each member's rows its own", () => {
  const others = (rows: GroupRow[]) => rows.filter((row) => row.sessionId !== sessionB.id);
  const allOpen = () => others(groupWithB(OPEN));

  it("does not change the open members' rows when another member resolves INVALID", () => {
    expect(others(groupWithB(invalidParent(sessionB.outcomeCount)))).toEqual(allOpen());
  });

  it("does not change the open members' rows when another member resolves with a winner", () => {
    const rows = groupWithB(resolvedParent(sessionB.outcomeCount, 1));

    expect(others(rows)).toEqual(allOpen());
    const alone = sessionResults(resolvedParent(sessionB.outcomeCount, 1), {}, sessionB.options)!;
    for (const row of rowsOf(rows, sessionB.id)) {
      expect(row.result).toEqual(alone.options[row.option.market.toLowerCase()]);
    }
    expect(rowsOf(rows, sessionB.id).find((row) => row.outcomeIndex === 0)?.result?.kind).toBe("not-selected");
  });

  it("selects only the resolved member's own outcome, though another member has the same index", () => {
    const rows = groupWithB(resolvedParent(sessionB.outcomeCount, 1));

    expect(rowsOf(rows, sessionA.id).find((row) => row.outcomeIndex === 1)?.result).toBeUndefined();
    expect(rowsOf(rows, sessionC.id).find((row) => row.outcomeIndex === 1)?.result).toBeUndefined();
  });
});

type ChildMarketRow = { id: string; session_id: string; parentOutcomeIndex: string; displayName: string };

describe("groupRows on the Devcon fixture", () => {
  const children = (
    JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "../../__fixtures__/devcon/live.json"), "utf8"),
    ) as { ChildMarket: ChildMarketRow[] }
  ).ChildMarket;
  const members = ["13", "14", "15"].map((id) => {
    const own = children.filter((child) => child.session_id === id);
    const options = own
      .map((child) => ({
        ...groupOption(id, Number(child.parentOutcomeIndex)),
        market: child.id as GroupSession["options"][number]["market"],
        name: child.displayName,
      }))
      .sort((a, b) => a.outcomeIndex - b.outcomeIndex);
    return { session: groupSession(id, own.length, { options }) };
  });

  it("lists all 75 events, each under its own session's index", () => {
    const rows = groupRows(members);

    expect(rows).toHaveLength(75);
    const perSession = Object.fromEntries(
      ["13", "14", "15"].map((id) => [id, Math.max(...rowsOf(rows, id).map((row) => row.outcomeIndex))]),
    );
    expect(perSession).toEqual({ "13": 26, "14": 23, "15": 23 });
  });
});

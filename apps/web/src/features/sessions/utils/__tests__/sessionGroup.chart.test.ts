import { describe, expect, it } from "vitest";

import type { SessionChartData, SessionStatus } from "../../types";
import { GRID_STEP_SECONDS } from "../chartSeries";
import { groupChart, groupStatus, groupTitle, type ChartMember } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

/** D41: the group draws one chart over every member's events, since per-event estimates compare across members. */

const H = GRID_STEP_SECONDS;
const T0 = 1_793_000_000 - (1_793_000_000 % H);

const at = (unix: number) => new Date(unix * 1000);

function chartData(sessionId: string, points: [number, number][]): SessionChartData {
  const option = groupSession(sessionId, 1).options[0]!;
  return [{ option, points: points.map(([timestamp, value]) => ({ timestamp, value })) }];
}

const member = (id: string, opens: number, closes: number | null, status: SessionStatus): ChartMember => ({
  session: groupSession(id, 1, { openedAt: at(opens), closesAt: closes === null ? null : at(closes) }),
  status,
  data: chartData(id, [[opens + 600, 40]]),
});

describe("groupChart", () => {
  it("charts every member's series together, in group order", () => {
    const early = member("61", T0, T0 + 3 * H, "closed");
    const late = member("62", T0 + 4 * H, T0 + 20 * H, "trading");

    expect(groupChart([early, late])!.data).toEqual([...early.data, ...late.data]);
  });

  it("starts at the earliest member's opening, in either group order", () => {
    const early = member("61", T0, T0 + 3 * H, "closed");
    const late = member("62", T0 + 4 * H, T0 + 20 * H, "trading");

    expect(groupChart([early, late])!.startTime).toBe(T0);
    expect(groupChart([late, early])!.startTime).toBe(T0);
  });

  it("runs to now while any member trades", () => {
    expect(groupChart([member("61", T0, T0 + 3 * H, "closed"), member("62", T0, T0 + 9 * H, "trading")])!.endTime).toBe(
      null,
    );
  });

  it("ends at the latest close once no member trades", () => {
    const members = [member("61", T0, T0 + 3 * H, "closed"), member("62", T0, T0 + 9 * H, "resolved")];

    expect(groupChart(members)!.endTime).toBe(T0 + 9 * H);
    expect(groupChart([...members].reverse())!.endTime).toBe(T0 + 9 * H);
  });

  it("runs to now where a member that no longer trades has no close", () => {
    expect(groupChart([member("61", T0, null, "closed"), member("62", T0, T0 + 9 * H, "closed")])!.endTime).toBe(null);
  });

  it("draws nothing for no members", () => {
    expect(groupChart([])).toBeUndefined();
  });
});

describe("groupStatus", () => {
  it.each<[SessionStatus[], SessionStatus]>([
    [["closed", "trading", "resolved"], "trading"],
    [["setting-up", "closed"], "setting-up"],
    [["unknown", "resolved"], "unknown"],
    [["resolved", "resolved"], "resolved"],
    [["resolved", "closed"], "closed"],
  ])("reads %j as %s", (statuses, expected) => {
    expect(groupStatus(statuses)).toBe(expected);
  });

  it("has none before any member is read", () => {
    expect(groupStatus([])).toBeUndefined();
  });
});

describe("groupTitle", () => {
  const members = [
    { outcomeCount: 5, itemNamePlural: "Films" },
    { outcomeCount: 10, itemNamePlural: "Films" },
    { outcomeCount: 4, itemNamePlural: "Films" },
  ];

  it("keeps the group's own title", () => {
    expect(groupTitle("  Harbour Film Festival 2027 ", members)).toBe("Harbour Film Festival 2027");
  });

  it("falls back to the event count and noun, never the group key", () => {
    expect(groupTitle("", members)).toBe("19 films");
    expect(groupTitle(" ", [{ outcomeCount: 3, itemNamePlural: null }])).toBe("3 branches");
  });

  it("has none while no member is read", () => {
    expect(groupTitle("", [])).toBeUndefined();
  });
});

import type { Address } from "viem";

import type { SessionOption } from "../../types";
import type { GroupSession } from "../sessionGroup";

/** A distinct address per session and slot, so no two members share a market. */
const address = (session: string, slot: number, kind: number) =>
  `0x${kind.toString(16).padStart(2, "0")}${session.padStart(6, "0")}${slot.toString(16).padStart(32, "0")}` as Address;

export function groupOption(session: string, outcomeIndex: number): SessionOption {
  return {
    market: address(session, outcomeIndex, 1),
    name: `Event ${session}.${outcomeIndex}`,
    color: "#336699",
    unit: null,
    lowerBound: 0,
    upperBound: 100,
    outcomeIndex,
    question: `Rating of event ${session}.${outcomeIndex}`,
    upToken: address(session, outcomeIndex, 2),
    downToken: address(session, outcomeIndex, 3),
    invalidToken: address(session, outcomeIndex, 4),
    underlyingToken: address(session, outcomeIndex, 5),
    blocks: [],
  };
}

/** A member session with `outcomeCount` events, indexed 0 to outcomeCount - 1 in its own parent. */
export function groupSession(
  id: string,
  outcomeCount: number,
  overrides: Partial<Omit<GroupSession, "id" | "outcomeCount">> = {},
): GroupSession {
  return {
    id,
    name: `Session ${id}`,
    outcomeCount,
    collateralDecimals: 18,
    options: Array.from({ length: outcomeCount }, (_, index) => groupOption(id, index)),
    openedAt: new Date("2026-11-01T00:00:00Z"),
    closesAt: new Date("2026-11-08T00:00:00Z"),
    ...overrides,
  };
}

import type { ParentResolution, SessionResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionResults, type OptionResult } from "@/features/resolution/utils/sessionResults";

import type { SessionChartData, SessionDetail, SessionOption, SessionStatus } from "../types";
import { buildChartSeries, chartEndTime } from "./chartSeries";
import { collateralVolume } from "./collateralVolume";

/** One member session of a group, as its own session page reads it. */
export type GroupSession = Pick<
  SessionDetail,
  "id" | "name" | "outcomeCount" | "collateralDecimals" | "options" | "openedAt" | "closesAt"
>;

/** One member's own figures, in wei of its own underlying (a parent outcome token). */
export interface MemberAmounts {
  session: GroupSession;
  cost: bigint;
  pnl: bigint;
  volume: bigint;
  notional: bigint;
  /** Held positions, marked at spot. */
  positions: bigint;
}

/** Collateral (sDAI) units. */
export interface GroupAmounts {
  cost: number;
  pnl: number;
  volume: number;
  notional: number;
  positions: number;
}

/** Each member's figures converted to collateral at its own outcome count, then summed. */
export function groupAmounts(members: readonly MemberAmounts[]): GroupAmounts {
  const total = (field: keyof GroupAmounts) =>
    members.reduce((sum, member) => sum + (collateralVolume(member.session, member[field]) ?? 0), 0);

  return {
    cost: total("cost"),
    pnl: total("pnl"),
    volume: total("volume"),
    notional: total("notional"),
    positions: total("positions"),
  };
}

/** A member's resolution reads; each undefined while unread, or the Error it failed with. */
export interface MemberResolution {
  parent: ParentResolution | Error | undefined;
  children: SessionResolution["children"] | Error | undefined;
}

export interface GroupRowsMember {
  session: GroupSession;
  resolution?: MemberResolution;
}

/** One event of the group, keyed by its session and its index among that session's own outcomes. */
export interface GroupRow {
  sessionId: string;
  outcomeIndex: number;
  option: SessionOption;
  /** Undefined while the member's parent has not resolved. */
  result: OptionResult | undefined;
}

/** Every member's events, each read against its own session alone. */
export function groupRows(members: readonly GroupRowsMember[]): GroupRow[] {
  return members.flatMap(({ session, resolution }) => {
    const results = sessionResults(resolution?.parent, resolution?.children, session.options);
    return session.options.map((option) => ({
      sessionId: session.id,
      outcomeIndex: option.outcomeIndex,
      option,
      result: results?.options[option.market.toLowerCase()],
    }));
  });
}

/** A parent outcome's pool price, 0 to 1, and its in-range liquidity. */
export interface DecisionPrice {
  outcomeIndex: number;
  price: number;
  liquidity: bigint;
}

export interface DecisionMember {
  session: GroupSession;
  status: SessionStatus;
  /** How many of the session's outcomes its parent is expected to select. */
  expectedRated: number;
  prices: readonly DecisionPrice[];
}

export interface DecisionRow {
  sessionId: string;
  outcomeIndex: number;
  /** The chance the parent selects this outcome, as the price implies within its own session. */
  impliedProbability: number;
  /** The outcome's pool holds no in-range liquidity. */
  illiquid: boolean;
  /** The member session no longer trades. */
  closed: boolean;
}

export function decisionRows(members: readonly DecisionMember[]): DecisionRow[] {
  return members.flatMap(({ session, status, expectedRated, prices }) =>
    prices.map(({ outcomeIndex, price, liquidity }) => ({
      sessionId: session.id,
      outcomeIndex,
      impliedProbability: price * expectedRated,
      illiquid: liquidity === 0n,
      closed: status !== "trading",
    })),
  );
}

export interface ChartMember {
  session: GroupSession;
  status: SessionStatus;
  data: SessionChartData;
}

/** Unix seconds. */
export interface MemberChart {
  sessionId: string;
  startTime: number;
  endTime: number;
  series: SessionChartData;
}

/** @param now unix seconds. */
export function groupChart(members: readonly ChartMember[], now: number): MemberChart[] {
  const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

  return members.map(({ session, status, data }) => {
    const startTime = seconds(session.openedAt);
    const closesAt = status !== "trading" && session.closesAt ? seconds(session.closesAt) : null;
    const endTime = chartEndTime(data, closesAt, now);
    return { sessionId: session.id, startTime, endTime, series: buildChartSeries(data, startTime, endTime) };
  });
}

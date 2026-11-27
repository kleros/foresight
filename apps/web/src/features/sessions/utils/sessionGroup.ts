import { sessionResults, type OptionResult } from "@/utils/sessionResults";

import type { ParentResolution, SessionResolution } from "@/types/sessionResolution";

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
  /** How many of the session's outcomes its parent is expected to select; not known before it resolves. */
  expectedRated?: number;
  /** Undefined while the prices are unread or their read failed. */
  prices: readonly DecisionPrice[] | undefined;
}

/** Places a decision price is ranked and shown at; prices equal to this many places tie. */
export const DECISION_PRICE_DIGITS = 4;

export interface DecisionRow {
  sessionId: string;
  outcomeIndex: number;
  /** Collateral per outcome token, as read; null where the outcome has no priced pool or the prices are unread. */
  price: number | null;
  /** The one highest price of its own session; no row leads where that price is shared. */
  leading: boolean;
  /** Price times the member's `expectedRated`; undefined without one. */
  impliedProbability?: number;
  /** The outcome's pool holds no in-range liquidity, or it has no pool; false while the prices are unread. */
  illiquid: boolean;
  /** The member session is not trading. */
  closed: boolean;
}

const ranked = (price: number | null) => (price === null ? -1 : Number(price.toFixed(DECISION_PRICE_DIGITS)));

/** One member's events, highest price first; tied and unpriced events keep their outcome order. */
function memberDecisions({ session, status, expectedRated, prices }: DecisionMember): DecisionRow[] {
  const rows = session.options.map(({ outcomeIndex }): DecisionRow => {
    const read = prices?.find((each) => each.outcomeIndex === outcomeIndex);
    return {
      sessionId: session.id,
      outcomeIndex,
      price: read?.price ?? null,
      leading: false,
      ...(read && expectedRated !== undefined ? { impliedProbability: read.price * expectedRated } : {}),
      illiquid: prices !== undefined && (read === undefined || read.liquidity === 0n),
      closed: status !== "trading",
    };
  });
  rows.sort((a, b) => ranked(b.price) - ranked(a.price) || a.outcomeIndex - b.outcomeIndex);

  const [top, next] = rows;
  if (top && top.price !== null && (next === undefined || ranked(top.price) > ranked(next.price))) top.leading = true;
  return rows;
}

/** Each member's events ranked against its own prices alone, one member's block after another. */
export function decisionRows(members: readonly DecisionMember[]): DecisionRow[] {
  return members.flatMap(memberDecisions);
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

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

/**
 * Each member's chart over its own window, as its session page draws it: from its opening, to its close once it
 * stops trading, else to now.
 * @param now unix seconds.
 */
export function groupChart(members: readonly ChartMember[], now: number): MemberChart[] {
  return members.map(({ session, status, data }) => {
    const startTime = seconds(session.openedAt);
    const closesAt = status !== "trading" && session.closesAt ? seconds(session.closesAt) : null;
    const endTime = chartEndTime(data, closesAt, now);
    return { sessionId: session.id, startTime, endTime, series: buildChartSeries(data, startTime, endTime) };
  });
}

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

const AMOUNT_FIELDS = ["cost", "pnl", "volume", "notional", "positions"] as const;

/** Each member's figures converted to collateral at its own outcome count, then summed. */
export function groupAmounts(members: readonly MemberAmounts[]): GroupAmounts {
  const totals: GroupAmounts = { cost: 0, pnl: 0, volume: 0, notional: 0, positions: 0 };
  for (const member of members) {
    for (const field of AMOUNT_FIELDS) totals[field] += collateralVolume(member.session, member[field]) ?? 0;
  }
  return totals;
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
    const results = resolution && sessionResults(resolution.parent, resolution.children, session.options);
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
  prices: readonly DecisionPrice[];
}

export interface DecisionRow {
  sessionId: string;
  outcomeIndex: number;
  /** Collateral per parent outcome token, as its pool prices it. */
  price: number;
  /** The highest price in its own session, by the price as shown; no row leads where the top prices tie. */
  leading: boolean;
  /** The outcome's pool holds no in-range liquidity. */
  illiquid: boolean;
  /** The member session no longer trades. */
  closed: boolean;
}

/** Places a decision price is shown and ranked with. */
export const DECISION_PRICE_DIGITS = 4;

const shownPrice = (price: number) => Number(price.toFixed(DECISION_PRICE_DIGITS));

export const formatDecisionPrice = (price: number) => price.toFixed(DECISION_PRICE_DIGITS);

/** Each member's rows as one block, in member order, ranked and led by that member's own prices. */
export function decisionRows(members: readonly DecisionMember[]): DecisionRow[] {
  return members.flatMap(({ session, status, prices }) => {
    const closed = status === "closed" || status === "resolved";
    const ranked = [...prices].sort(
      (a, b) => shownPrice(b.price) - shownPrice(a.price) || a.outcomeIndex - b.outcomeIndex,
    );
    const [top, second] = ranked;
    const hasLeader = top !== undefined && (second === undefined || shownPrice(top.price) > shownPrice(second.price));
    return ranked.map((each) => ({
      sessionId: session.id,
      outcomeIndex: each.outcomeIndex,
      price: each.price,
      leading: hasLeader && each === top,
      illiquid: each.liquidity === 0n,
      closed,
    }));
  });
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
 * Each member's chart over its own window, as its session page draws it: from its opening, to its close once it no
 * longer trades, else to now.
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

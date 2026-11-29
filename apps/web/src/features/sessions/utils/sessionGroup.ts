import { sessionResults, type OptionResult } from "@/utils/sessionResults";

import type { ParentResolution, SessionResolution } from "@/types/sessionResolution";

import type { SessionChartData, SessionDetail, SessionOption, SessionStatus } from "../types";
import { collateralVolume } from "./collateralVolume";
import { optionNoun } from "./optionNoun";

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

/** One chart over every member's events; unix seconds. */
export interface GroupChart {
  data: SessionChartData;
  /** The earliest member's opening. */
  startTime: number;
  /** The latest member's close once none trades; null while any trades, or a member has no close. */
  endTime: number | null;
}

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

/** Per-event estimates share one axis across members, so their series chart together. */
export function groupChart(members: readonly ChartMember[]): GroupChart | undefined {
  if (members.length === 0) return undefined;
  const closes = members.map(({ session }) => session.closesAt);
  const ended = members.every(({ status }) => status !== "trading") && closes.every((close) => close !== null);
  return {
    data: members.flatMap(({ data }) => data),
    startTime: Math.min(...members.map(({ session }) => seconds(session.openedAt))),
    endTime: ended ? Math.max(...closes.map((close) => seconds(close!))) : null,
  };
}

/** One status for the group: trading while any member trades, resolved once all have. */
export function groupStatus(statuses: readonly SessionStatus[]): SessionStatus | undefined {
  if (statuses.length === 0) return undefined;
  for (const status of ["trading", "setting-up", "unknown"] as const) if (statuses.includes(status)) return status;
  return statuses.every((status) => status === "resolved") ? "resolved" : "closed";
}

/** The group's title, or its event count and noun where it has none. */
export function groupTitle(
  title: string,
  members: readonly { outcomeCount: number; itemNamePlural: string | null }[],
): string | undefined {
  if (title.trim()) return title.trim();
  if (members.length === 0) return undefined;
  const count = members.reduce((sum, member) => sum + member.outcomeCount, 0);
  return `${count} ${optionNoun(members[0]!.itemNamePlural)}`;
}

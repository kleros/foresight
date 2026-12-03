import { nextBranchColor } from "@/utils/branchColor";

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

/** Each event's colour on the group page, keyed by lowercase market: its own, unless an earlier event took it. */
export function groupColors(members: readonly { options: readonly Pick<SessionOption, "market" | "color">[] }[]) {
  const taken: string[] = [];
  const colors: Record<string, string> = {};
  for (const { options } of members) {
    for (const option of options) {
      const own = option.color.toLowerCase();
      const color = taken.includes(own) ? nextBranchColor(taken) : own;
      taken.push(color);
      colors[option.market.toLowerCase()] = color;
    }
  }
  return colors;
}

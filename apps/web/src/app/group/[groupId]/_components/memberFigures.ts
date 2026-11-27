import type { RealisedPortfolio } from "@/features/resolution/api/getRealisedPnl";
import type { SessionDetail, SessionStats } from "@/features/sessions/types";
import { groupAmounts, type GroupAmounts } from "@/features/sessions/utils/sessionGroup";

import type { ParentResolution } from "@/types/sessionResolution";

import type { MyTrades } from "../../../market/[parentMarket]/_components/useMyTrades";

/** A member's own figures in wei of its underlying, or why they are not known. */
export interface MemberFigures {
  session: SessionDetail;
  /** The session's volume and notional volume. */
  market: { volume: bigint; notional: bigint } | "unread" | "failed";
  /** The visitor's own figures; "none" where they hold nothing and made no prediction in the session. */
  visitor: { cost: bigint; pnl: bigint; positions: bigint; partial: boolean } | "none" | "unread" | "failed";
}

export function memberFigures(
  session: SessionDetail,
  stats: { data: SessionStats | undefined; isError: boolean },
  trades: MyTrades,
  settlement?: {
    parent: ParentResolution | Error | undefined;
    portfolio: { data: RealisedPortfolio | undefined; isError: boolean };
  },
): MemberFigures {
  const market = stats.data
    ? { volume: stats.data.volumeUnderlying, notional: stats.data.volumeOutcome }
    : stats.isError
      ? "failed"
      : "unread";

  if (settlement && trades.status !== "disconnected") {
    const { parent, portfolio } = settlement;
    if (parent instanceof Error) return { session, market, visitor: "failed" };
    if (parent === undefined) return { session, market, visitor: "unread" };
    if (parent.resolved) {
      if (portfolio.isError) return { session, market, visitor: "failed" };
      if (!portfolio.data) return { session, market, visitor: "unread" };
      const { pnl, positions } = portfolio.data;
      const hasFigures = Object.values(pnl.options).some(
        (option) => option.cost !== 0n || (option.status === "settled" && option.payout !== 0n),
      );
      if (!hasFigures) return { session, market, visitor: "none" };
      // groupAmounts expects underlying; realised figures are already in collateral.
      const count = BigInt(session.outcomeCount);
      return {
        session,
        market,
        visitor: {
          cost: pnl.session.cost * count,
          positions: positions * count,
          pnl: pnl.session.pnl * count,
          partial: pnl.session.waiting.length > 0,
        },
      };
    }
  }

  switch (trades.status) {
    case "disconnected":
    case "empty":
      return { session, market, visitor: "none" };
    case "loading":
      return { session, market, visitor: "unread" };
    case "error":
      return { session, market, visitor: "failed" };
    case "ready":
      return {
        session,
        market,
        visitor: trades.portfolio ?? {
          cost: trades.total.cost,
          pnl: trades.total.pnl,
          positions: trades.positions.reduce((sum, { pnl }) => (pnl.available ? sum + pnl.value : sum), 0n),
          partial: trades.total.excluded > 0,
        },
      };
  }
}

/** Each part of the totals: its figures once every member's are read, else why not. */
export type TotalsPart = { state: "read"; amounts: GroupAmounts } | { state: "unread" | "failed" };

export interface GroupTotals {
  market: TotalsPart;
  /** "none" where the visitor has no figures in any member. */
  visitor: TotalsPart | { state: "none" };
  /** Some of the visitor's positions could not be valued, so the totals leave them out. */
  partial: boolean;
}

/** @param members undefined while a member is unread, "failed" where its session could not be read. */
export function groupTotals(members: readonly (MemberFigures | "failed" | undefined)[]): GroupTotals {
  const read = members.filter((member): member is MemberFigures => member !== undefined && member !== "failed");
  const sessionFailed = members.includes("failed");
  const sessionUnread = members.includes(undefined);
  const part = (
    figures: (member: MemberFigures) => MemberFigures["market"] | MemberFigures["visitor"],
  ): TotalsPart["state"] => {
    if (sessionFailed || read.some((member) => figures(member) === "failed")) return "failed";
    if (sessionUnread || read.some((member) => figures(member) === "unread")) return "unread";
    return "read";
  };

  const amounts = groupAmounts(
    read.map(({ session, market, visitor }) => ({
      session,
      volume: typeof market === "object" ? market.volume : 0n,
      notional: typeof market === "object" ? market.notional : 0n,
      cost: typeof visitor === "object" ? visitor.cost : 0n,
      pnl: typeof visitor === "object" ? visitor.pnl : 0n,
      positions: typeof visitor === "object" ? visitor.positions : 0n,
    })),
  );
  const marketState = part((member) => member.market);
  const visitorState = part((member) => member.visitor);
  const traded = read.some((member) => typeof member.visitor === "object");

  return {
    market: marketState === "read" ? { state: "read", amounts } : { state: marketState },
    visitor:
      visitorState !== "read" ? { state: visitorState } : traded ? { state: "read", amounts } : { state: "none" },
    partial: read.some((member) => typeof member.visitor === "object" && member.visitor.partial),
  };
}

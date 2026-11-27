import type { SessionDetail, SessionStats } from "@/features/sessions/types";
import { groupAmounts, type GroupAmounts } from "@/features/sessions/utils/sessionGroup";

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
): MemberFigures {
  const market = stats.data
    ? { volume: stats.data.volumeUnderlying, notional: stats.data.volumeOutcome }
    : stats.isError
      ? "failed"
      : "unread";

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
        visitor: {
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

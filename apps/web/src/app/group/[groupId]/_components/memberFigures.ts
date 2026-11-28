import type { Address } from "viem";

import type { RealisedPortfolio } from "@/features/resolution/api/getRealisedPnl";
import type { SessionLedger } from "@/features/sessions/api/getSessionLedger";
import type { SessionDetail, SessionStats } from "@/features/sessions/types";
import { groupAmounts, type GroupAmounts } from "@/features/sessions/utils/sessionGroup";
import { sessionPortfolio } from "@/features/sessions/utils/sessionPortfolio";

import type { ParentResolution } from "@/types/sessionResolution";

/** A member's own figures in wei of its underlying, or why they are not known. */
export interface MemberFigures {
  session: SessionDetail;
  /** The session's volume and notional volume. */
  market: { volume: bigint; notional: bigint } | "unread" | "failed";
  /** The visitor's own figures; "none" where they hold nothing and paid nothing in the session. */
  visitor: { cost: bigint; pnl: bigint; positions: bigint; partial: boolean } | "none" | "unread" | "failed";
}

/** The connected visitor's reads for one member. */
export interface VisitorReads {
  connected: boolean;
  /** The deployed trade wallet: undefined while unread, null where none is deployed. */
  wallet: { data: Address | null | undefined; isError: boolean };
  ledger: { data: SessionLedger | undefined; isError: boolean };
}

type Read<T> = { data: T | undefined; isError: boolean };

/** A read's data, or why there is none; a failed refetch is "failed" though the query keeps its cached data. */
const known = <T>(read: Read<T>): T | "unread" | "failed" =>
  read.isError ? "failed" : read.data !== undefined ? read.data : "unread";

export function memberFigures(
  session: SessionDetail,
  stats: Read<SessionStats>,
  reads: VisitorReads,
  settlement: {
    parent: ParentResolution | Error | undefined;
    portfolio: Read<RealisedPortfolio>;
  },
): MemberFigures {
  const read = known(stats);
  const market = typeof read === "object" ? { volume: read.volumeUnderlying, notional: read.volumeOutcome } : read;
  return { session, market, visitor: reads.connected ? visitorFigures(session, read, reads, settlement) : "none" };
}

function visitorFigures(
  session: SessionDetail,
  stats: SessionStats | "unread" | "failed",
  reads: VisitorReads,
  { parent, portfolio }: Parameters<typeof memberFigures>[3],
): MemberFigures["visitor"] {
  if (parent instanceof Error) return "failed";
  if (parent === undefined) return "unread";
  if (parent.resolved) {
    if (portfolio.isError) return "failed";
    if (!portfolio.data) return "unread";
    const { pnl, positions } = portfolio.data;
    const hasFigures = Object.values(pnl.options).some(
      (option) => option.cost !== 0n || (option.status === "settled" && option.payout !== 0n),
    );
    if (!hasFigures) return "none";
    // groupAmounts expects underlying; realised figures are already in collateral.
    const count = BigInt(session.outcomeCount);
    return {
      cost: pnl.session.cost * count,
      positions: positions * count,
      pnl: pnl.session.pnl * count,
      partial: pnl.session.waiting.length > 0,
    };
  }

  const { wallet } = reads;
  if (wallet.data === null) return "none";
  if (wallet.data === undefined) return wallet.isError ? "failed" : "unread";
  const ledger = known(reads.ledger);
  if (typeof ledger !== "object") return ledger;
  if (ledger.splitCost === 0n && Object.values(ledger.balances).every((balance) => balance === 0n)) return "none";
  if (typeof stats !== "object") return stats;
  return sessionPortfolio(session, stats.pools, ledger);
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

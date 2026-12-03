import type { SessionLedger } from "@/features/sessions/api/getSessionLedger";
import type { SessionDetail, SessionStats } from "@/features/sessions/types";
import { groupAmounts, type GroupAmounts, type GroupSession } from "@/features/sessions/utils/sessionGroup";
import { sessionPortfolio } from "@/features/sessions/utils/sessionPortfolio";

import { traded } from "@/app/market/[parentMarket]/_components/useRealisedPnl";
import type { ParentResolution } from "@/types/sessionResolution";

import type { Settlement } from "./settlement";

export type Known<T> = T | "unread" | "failed";

/** In wei of the member's own underlying. */
export interface VisitorFigures {
  cost: bigint;
  positions: bigint;
  pnl: bigint;
  /** Some of the visitor's options could not be valued, or wait for their own market's result. */
  partial: boolean;
}

/** One member's figures, or why each part is not known. */
export interface MemberFigures {
  session: GroupSession;
  symbol: string | null;
  /** The session's volume and notional volume, in underlying wei. */
  market: Known<{ volume: bigint; notional: bigint }>;
  /** "none" where the visitor is not connected, or put nothing in and holds nothing. */
  visitor: Known<VisitorFigures | "none">;
}

type Read<T> = { data: T | undefined; isError: boolean };

/** A failed read is failed though its query keeps older data, so a money figure never goes stale silently. */
const known = <T>(read: Read<T>): Known<T> =>
  read.isError ? "failed" : read.data === undefined ? "unread" : read.data;

export interface MemberReads {
  session: GroupSession & Pick<SessionDetail, "collateralSymbol">;
  stats: Read<SessionStats>;
  parent: ParentResolution | Error | undefined;
  connected: boolean;
  ledger: Read<SessionLedger>;
  settlement: Read<Settlement>;
}

/** Realised figures are sDAI; one sDAI is outcomeCount of the member's underlying. */
function settledFigures(session: GroupSession, { pnl, held }: Settlement): VisitorFigures | "none" {
  if (held === 0n && pnl.session.waiting.length === 0 && !Object.values(pnl.options).some(traded)) return "none";
  const underlying = (sdai: bigint) => sdai * BigInt(session.outcomeCount);
  return {
    cost: underlying(pnl.session.cost),
    positions: underlying(held),
    pnl: underlying(pnl.session.pnl),
    partial: pnl.session.waiting.length > 0,
  };
}

function visitorFigures(reads: MemberReads): MemberFigures["visitor"] {
  const { session, parent } = reads;
  if (!reads.connected) return "none";
  if (parent === undefined) return "unread";
  if (parent instanceof Error) return "failed";
  if (parent.resolved) {
    const settlement = known(reads.settlement);
    return typeof settlement === "string" ? settlement : settledFigures(session, settlement);
  }
  const ledger = known(reads.ledger);
  if (typeof ledger === "string") return ledger;
  if (ledger.splitCost === 0n && Object.values(ledger.balances).every((balance) => balance === 0n)) return "none";
  const stats = known(reads.stats);
  return typeof stats === "string" ? stats : sessionPortfolio(session.options, stats.pools, ledger);
}

export function memberFigures(reads: MemberReads): MemberFigures {
  const stats = known(reads.stats);
  return {
    session: reads.session,
    symbol: reads.session.collateralSymbol,
    market: typeof stats === "string" ? stats : { volume: stats.volumeUnderlying, notional: stats.volumeOutcome },
    visitor: visitorFigures(reads),
  };
}

/** Changes whenever any figure, state or the conversion it is made at changes. */
export const figuresKey = (figures: MemberFigures | "failed" | undefined) =>
  JSON.stringify(
    figures && figures !== "failed"
      ? {
          session: [figures.session.id, figures.session.outcomeCount, figures.session.collateralDecimals],
          symbol: figures.symbol,
          market: figures.market,
          visitor: figures.visitor,
        }
      : (figures ?? null),
    (_, value: unknown) => (typeof value === "bigint" ? value.toString() : value),
  );

export type TotalsPart =
  { state: "read"; amounts: GroupAmounts; partial: boolean } | { state: "unread" | "failed" | "none" };

/** The group's volumes with each member's own, in group order. */
export type MarketPart =
  | { state: "read"; amounts: GroupAmounts; members: readonly { session: GroupSession; amounts: GroupAmounts }[] }
  | { state: "unread" | "failed" };

export interface GroupTotals {
  symbol: string | null;
  market: MarketPart;
  visitor: TotalsPart;
}

type Part = MemberFigures["market"] | MemberFigures["visitor"];

/** @param members in group order: undefined while a member is unread, "failed" where its session could not be read. */
export function groupTotals(members: readonly (MemberFigures | "failed" | undefined)[]): GroupTotals {
  const read = members.filter((member): member is MemberFigures => member !== undefined && member !== "failed");
  const state = (part: (member: MemberFigures) => Part): "read" | "unread" | "failed" =>
    members.includes("failed") || read.some((member) => part(member) === "failed")
      ? "failed"
      : members.includes(undefined) || read.some((member) => part(member) === "unread")
        ? "unread"
        : "read";
  const zero = { volume: 0n, notional: 0n, cost: 0n, pnl: 0n, positions: 0n };

  const marketState = state((member) => member.market);
  const volumes = read.map(({ session, market }) => ({
    ...zero,
    session,
    ...(typeof market === "object" ? market : {}),
  }));
  const market: MarketPart =
    marketState === "read"
      ? {
          state: "read",
          amounts: groupAmounts(volumes),
          members: volumes.map((volume) => ({ session: volume.session, amounts: groupAmounts([volume]) })),
        }
      : { state: marketState };

  const visitorState = state((member) => member.visitor);
  const held = read.flatMap(({ session, visitor }) => (typeof visitor === "object" ? [{ session, visitor }] : []));
  const visitor: TotalsPart =
    visitorState !== "read"
      ? { state: visitorState }
      : held.length === 0
        ? { state: "none" }
        : {
            state: "read",
            partial: held.some(({ visitor }) => visitor.partial),
            amounts: groupAmounts(
              held.map(({ session, visitor: { cost, positions, pnl } }) => ({
                ...zero,
                session,
                cost,
                positions,
                pnl,
              })),
            ),
          };

  return { symbol: read[0]?.symbol ?? null, market, visitor };
}

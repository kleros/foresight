import type { GroupShareRow } from "@/features/predict/components/GroupShareReview";
import type { GroupMember } from "@/features/predict/flow/group";
import type { PredictCtx } from "@/features/predict/flow/types";
import type { GroupPredictProgress } from "@/features/predict/run/groupDriver";
import type { SelectedEstimate } from "@/features/predict/types";
import { selectedEstimates } from "@/features/predict/utils/estimates";
import type { SessionDetail, SessionStatus } from "@/features/sessions/types";

import { sessionOptionTokens, toPredictOptions } from "@/app/market/[parentMarket]/_components/toPredictOptions";

import type { MemberRead } from "./MemberEvents";

/** One member as a grouped prediction would place it. */
export interface GroupPick {
  detail: SessionDetail;
  status: SessionStatus;
  /** Its estimates away from the market; empty where it is not trading or holds no liquidity. */
  selected: SelectedEstimate[];
}

/** Keyed by lowercase parent market, then lowercase child market, as the estimate store keeps them. */
export type StoredEstimates = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** Every member as a pick, in group order; null until every member is read. */
export function groupPicks(reads: readonly (MemberRead | undefined)[], estimates: StoredEstimates): GroupPick[] | null {
  const picks: GroupPick[] = [];
  for (const read of reads) {
    if (!read?.detail || !read.status) return null;
    const { detail, status } = read;
    const tradable = status === "trading" && read.hasLiquidity !== false && !read.marketUnknown;
    picks.push({
      detail,
      status,
      selected: tradable
        ? selectedEstimates(detail.options, estimates[detail.parentMarket.toLowerCase()] ?? {}, read.marketEstimates)
        : [],
    });
  }
  return picks;
}

export type GroupBlocker =
  | "loading"
  | "failed"
  | "closed"
  | "unsupported"
  | "unfinished"
  | "no-liquidity"
  | "no-move"
  | "disconnected"
  | "syncing";

/** Why grouped Predict is off, one cause by priority; null when it is on. */
export function groupBlocker(args: {
  reads: readonly (MemberRead | undefined)[];
  picks: readonly GroupPick[] | null;
  connected: boolean;
  /** True while a stored grouped run waits. */
  hasStoredRun: boolean;
  /** The indexer trails the chain, or is unread, so the market numbers the estimates are set against may be old. */
  indexerBehind: boolean;
}): GroupBlocker | null {
  const { reads, picks } = args;
  if (!picks) return reads.some((read) => read?.failed) ? "failed" : "loading";
  if (!picks.some((pick) => pick.status === "trading")) return "closed";
  if (new Set(picks.map((pick) => pick.detail.collateralToken?.toLowerCase() ?? null)).size !== 1) {
    return "unsupported";
  }
  if (picks.some((pick) => pick.detail.collateralToken === null)) return "unsupported";
  if (args.hasStoredRun) return "unfinished";
  if (reads.every((read) => read?.hasLiquidity === false)) return "no-liquidity";
  if (!picks.some((pick) => pick.selected.length > 0)) return "no-move";
  if (!args.connected) return "disconnected";
  if (args.indexerBehind) return "syncing";
  return null;
}

/** Each member as the group run plans it: its own context, the options it moves and every option it has. */
export function toGroupMembers(
  picks: readonly GroupPick[],
  /** The context every member shares; `groupBlocker` has checked they share one collateral. */
  base: Omit<PredictCtx, "parentMarket">,
): GroupMember[] {
  return picks.map(({ detail, selected }) => ({
    sessionId: detail.id,
    ctx: { ...base, parentMarket: detail.parentMarket },
    options: toPredictOptions(detail, selected),
    sessionOptions: sessionOptionTokens(detail),
  }));
}

/** The share review's rows, one per member in group order, named by the member's own title. */
export const shareRows = (picks: readonly GroupPick[]): GroupShareRow[] =>
  picks.map(({ detail, selected }) => ({
    sessionId: detail.id,
    title: detail.question,
    moved: toPredictOptions(detail, selected).length,
  }));

export interface GroupPlaced {
  /** Sessions whose share was placed, in whole or in part. */
  sessions: number;
  /** Sessions whose share stayed in the trade wallet. */
  idle: number;
  /** Estimates in the placed sessions, and the collateral their shares put in. */
  estimates: number;
  amount: bigint;
  collateral: { symbol: string; decimals: number };
}

/** What a finished group run placed, for the card's note and the success popup. */
export function placedOf(
  progress: GroupPredictProgress,
  picks: readonly GroupPick[],
  collateral: GroupPlaced["collateral"],
): GroupPlaced {
  const placed = progress.subRuns.filter((sub) => sub.state === "settled" || sub.state === "partial");
  return {
    sessions: placed.length,
    idle: progress.subRuns.filter((sub) => sub.state === "idle").length,
    estimates: placed.reduce(
      (sum, sub) => sum + (picks.find((pick) => pick.detail.id === sub.sessionId)?.selected.length ?? 0),
      0,
    ),
    amount: placed.reduce((sum, sub) => sum + sub.share, 0n),
    collateral,
  };
}

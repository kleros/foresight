import type { GroupShareRow } from "@/features/predict/components/GroupShareReview";
import type { GroupMember } from "@/features/predict/flow/group";
import type { PredictCtx } from "@/features/predict/flow/types";
import type { GroupPredictProgress } from "@/features/predict/run/groupDriver";
import type { SubRunStopReason } from "@/features/predict/run/groupJournal";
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
  /** Of `sessions`, those placed in part: a later batch stopped after its share was split. */
  partial?: number;
  /** Sessions whose share stayed in the trade wallet. */
  idle: number;
  /** Why the first idle session traded nothing. */
  idleReason?: SubRunStopReason;
  /** A deposit or credits transfer reached the trade wallet. */
  fundsLanded?: boolean;
  /** The estimates of the sessions placed in whole. */
  estimates: number;
  /** The names of the idle sessions' estimates. */
  leftOut?: string[];
  /** The collateral the placed sessions split; absent where a credits split is not known. */
  amount?: bigint;
  collateral: { symbol: string; decimals: number };
}

/**
 * What a finished group run placed, for the card's note and the success popup. `splits`: the collateral each session
 * split as shown, by session id; without them each share counts as its own split.
 */
export function placedOf(
  progress: GroupPredictProgress,
  picks: readonly GroupPick[],
  collateral: GroupPlaced["collateral"],
  splits?: Readonly<Record<string, bigint | undefined>>,
): GroupPlaced {
  const selectedOf = (sessionId: string) => picks.find((pick) => pick.detail.id === sessionId)?.selected ?? [];
  const settled = progress.subRuns.filter((sub) => sub.state === "settled");
  const placed = progress.subRuns.filter((sub) => sub.state === "settled" || sub.state === "partial");
  const idle = progress.subRuns.filter((sub) => sub.state === "idle");
  const split = placed.map((sub) => (splits ? splits[sub.sessionId] : sub.share));
  const idleReason = idle.find((sub) => sub.idle)?.idle;
  return {
    sessions: placed.length,
    partial: placed.length - settled.length,
    idle: idle.length,
    ...(idleReason ? { idleReason } : {}),
    fundsLanded: progress.setup?.funds === "success",
    estimates: settled.reduce((sum, sub) => sum + selectedOf(sub.sessionId).length, 0),
    leftOut: idle.flatMap((sub) => selectedOf(sub.sessionId).map((estimate) => estimate.scale.name)),
    ...(split.every((each) => each !== undefined) ? { amount: split.reduce((sum, each) => sum + each, 0n) } : {}),
    collateral,
  };
}

import type { GroupFailureReason, GroupPredictProgress, SubRunProgress } from "@/features/predict/run/groupDriver";
import { CONFIRM_MOVED, failureText } from "@/features/predict/utils/predictSteps";

import type { PopupStatusLine } from "@/components/ui/StatusGlyph";
import type { TimelineStep } from "@/components/ui/StepsTimeline";

import { ownedAmount } from "@/utils/amount";

export type GroupActionKind = "start" | "confirm" | "resume" | "retry" | "none";

export interface GroupAction {
  kind: GroupActionKind;
  text: string;
  busyText?: string;
  isDisabled: boolean;
}

const BUSY: Partial<Record<GroupPredictProgress["stage"], string>> = {
  quoting: "Checking prices…",
  signing: "Confirm in your wallet",
  confirming: "Confirming…",
};

/**
 * What the popup's main button does for `progress`. `ready`: the form can start a run (a wallet on the chain, an
 * amount within the balance, and its shares).
 */
export function mainAction({
  progress,
  ready,
  stored,
  indexerBehind,
}: {
  progress: GroupPredictProgress | null;
  ready: boolean;
  /** A group record is stored, so a stop goes on from it rather than from the form. */
  stored: boolean;
  /** The indexer trails the chain, so the members every send is checked against may be old. */
  indexerBehind: boolean;
}): GroupAction {
  const stage = progress?.stage ?? "idle";
  const busyText = BUSY[stage];
  if (busyText) return { kind: "none", text: "Predict", busyText, isDisabled: true };
  if (stage === "moved") return { kind: "confirm", text: CONFIRM_MOVED, isDisabled: indexerBehind };
  if (stage === "review") return { kind: "resume", text: "Resume", isDisabled: indexerBehind };
  if (stage === "halted" && stored) {
    const canRetry = Boolean(progress?.failure?.retryable) || retriesSubRun(progress);
    return { kind: "retry", text: "Try again", isDisabled: !canRetry || indexerBehind };
  }
  return { kind: "start", text: "Predict", isDisabled: !ready || indexerBehind };
}

/** Closing the popup throws a stopped run away only where no record is stored, so nothing of it was signed. */
export const closeDiscards = (stage: GroupPredictProgress["stage"], stored: boolean): boolean =>
  stage === "halted" && !stored;

/** A sub-run that stopped on its own failure: the group retries it, or starts it again where it signed nothing. */
const retriesSubRun = (progress: GroupPredictProgress | null | undefined) =>
  progress?.subRuns.some((sub) => sub.state === "halted") ?? false;

const SESSIONS_CHANGED =
  "A question in this group changed since this prediction started. Discard it to start again.";

/** The group popup has no Settings, so a revert names the button it does have. */
const REVERTED = "The trade failed at these prices. Try again.";

/** Said after a stop once a sub-run has placed part of the group. */
export const NOT_PLACED = "Whatever is not placed stays in your trade wallet.";

export const groupFailureText = (reason: GroupFailureReason): string =>
  reason === "sessions-changed" ? SESSIONS_CHANGED : reason === "reverted" ? REVERTED : failureText(reason);

const STATE_TEXT: Record<SubRunProgress["state"], string> = {
  pending: "To do",
  running: "In progress",
  settled: "Placed",
  partial: "Partly placed",
  idle: "Nothing to trade",
  moved: "Prices moved",
  halted: "Stopped",
};

const STATE_VIEW: Record<SubRunProgress["state"], TimelineStep["view"]> = {
  pending: "idle",
  running: "running",
  settled: "done",
  partial: "done",
  idle: "inactive",
  moved: "running",
  halted: "failed",
};

/** One timeline row per session with a share, titled by the session and saying its share and how it went. */
export function groupSteps(args: {
  progress: GroupPredictProgress | null;
  titleOf: (sessionId: string) => string;
  collateral: { symbol: string; decimals: number };
}): TimelineStep[] {
  const { progress, titleOf, collateral } = args;
  return (progress?.subRuns ?? []).map((sub) => {
    const running = sub.state === "running" && progress ? BUSY[progress.stage] : undefined;
    const batches = sub.batches > 1 && sub.state !== "pending" ? ` · ${sub.batchesDone} of ${sub.batches}` : "";
    return {
      key: sub.sessionId,
      title: titleOf(sub.sessionId),
      subtitle: `${ownedAmount(sub.share, collateral.decimals)} ${collateral.symbol} · ${running ?? STATE_TEXT[sub.state]}${batches}`,
      view: STATE_VIEW[sub.state],
    };
  });
}

/** The popup's one status line: the run's stop, a moved session, a stored run under review, or `notice`. */
export function groupStatusLine(args: {
  progress: GroupPredictProgress | null;
  titleOf: (sessionId: string) => string;
  /** What the visitor has to do before a run can start. */
  notice?: string;
}): PopupStatusLine | null {
  const { progress, titleOf, notice } = args;
  if (progress?.failure) {
    const text = groupFailureText(progress.failure.reason);
    // the first sub-run to place anything carried the deposit and the credits, so the rest of them is in the trade wallet
    const funded = progress.subRuns.some((sub) => sub.state === "settled" || sub.state === "partial");
    return { text: funded ? `${text} ${NOT_PLACED}` : text, tone: "error" };
  }
  const moved = progress?.subRuns.find((sub) => sub.state === "moved");
  if (moved) return { text: `Prices moved in ${titleOf(moved.sessionId)}. Check them, then confirm.`, tone: "warning" };
  if (progress?.stage === "review") {
    return { text: "This grouped prediction did not finish. Resume it, or discard it.", tone: "warning" };
  }
  return notice ? { text: notice, tone: "neutral" } : null;
}

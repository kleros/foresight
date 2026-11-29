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
 * amount within the balance, its shares, and market data that is not being read again).
 */
export function mainAction({ progress, ready }: { progress: GroupPredictProgress | null; ready: boolean }): GroupAction {
  const stage = progress?.stage ?? "idle";
  const busyText = BUSY[stage];
  if (busyText) return { kind: "none", text: "Predict", busyText, isDisabled: true };
  if (stage === "moved") return { kind: "confirm", text: CONFIRM_MOVED, isDisabled: false };
  if (stage === "review") return { kind: "resume", text: "Resume", isDisabled: false };
  if (stage === "halted" && (progress?.subRuns.length ?? 0) > 0) {
    return { kind: "retry", text: "Try again", isDisabled: !progress?.failure?.retryable && !retriesSubRun(progress) };
  }
  return { kind: "start", text: "Predict", isDisabled: !ready };
}

/** A sub-run that stopped on its own failure: the group retries it, or starts it again where it signed nothing. */
const retriesSubRun = (progress: GroupPredictProgress | null | undefined) =>
  progress?.subRuns.some((sub) => sub.state === "halted") ?? false;

const GROUP_COPY: Record<Extract<GroupFailureReason, "sessions-changed">, string> = {
  "sessions-changed": "A question in this group changed since this prediction started. Discard it to start again.",
};

/** Said after a stop once a sub-run has placed part of the group. */
export const NOT_PLACED = "Whatever is not placed stays in your trade wallet.";

export const groupFailureText = (reason: GroupFailureReason): string =>
  reason === "sessions-changed" ? GROUP_COPY[reason] : failureText(reason);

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

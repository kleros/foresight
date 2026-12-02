import type {
  GroupFailureReason,
  GroupPredictProgress,
  GroupSetup,
  SubRunProgress,
} from "@/features/predict/run/groupDriver";
import { CONFIRM_MOVED, failureText } from "@/features/predict/utils/predictSteps";

import type { PopupStatusLine } from "@/components/ui/StatusGlyph";
import type { TimelineStep } from "@/components/ui/StepsTimeline";

import { shortenAddress } from "@/utils/address";
import { ownedAmount } from "@/utils/amount";

import type { GroupPlaced } from "./groupPredict";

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
    return { kind: "retry", text: "Try again", isDisabled: !progress?.mayRetry || indexerBehind };
  }
  return { kind: "start", text: "Predict", isDisabled: !ready || indexerBehind };
}

/** Closing the popup throws a stopped run away only where no record is stored, so nothing of it was signed. */
export const closeDiscards = (stage: GroupPredictProgress["stage"], stored: boolean): boolean =>
  stage === "halted" && !stored;

export const SYNCING = "Waiting for the market data to catch up with the chain.";

/** The indexer-lag read failed, so Predict waits as it does on a lagging indexer. */
export const LAG_UNREAD = "Could not check that the market data is current. Trying again…";

export const PRICES_FAILED = "Prices could not be read.";

/** A stored run's credits swap has no quote, so Resume has nothing to hold it to. */
export const RESUME_CREDITS_UNPRICED = "Could not get a price for your credits. Try resuming later.";

const SESSIONS_CHANGED = "A question in this group changed since this prediction started. Discard it to start again.";

/** The group popup has no Settings, so a revert names the button it does have. */
const REVERTED = "The trade failed at these prices. Try again.";

/** Said after a stop once a sub-run has placed part of the group. */
export const NOT_PLACED = "The rest is in your trade wallet.";

const DISCONNECTED = "Your wallet disconnected. Connect it and try again.";

export const groupFailureText = (reason: GroupFailureReason): string =>
  reason === "sessions-changed"
    ? SESSIONS_CHANGED
    : reason === "disconnected"
      ? DISCONNECTED
      : reason === "reverted"
        ? REVERTED
        : failureText(reason);

/** The card's note after a run: where it placed, or that it placed nothing and why. */
export function placedNote(placed: GroupPlaced): string {
  if (placed.sessions === 0) {
    return [
      "Nothing was placed.",
      ...(placed.idleReason ? [failureText(placed.idleReason)] : []),
      ...(placed.fundsLanded ? ["The amount is in your trade wallet."] : []),
    ].join(" ");
  }
  const partial = placed.partial ? `, ${placed.partial} of them in part` : "";
  const idle = placed.idle > 0 ? ` Nothing to trade in ${placed.idle}; its share is in your trade wallet.` : "";
  return `Placed in ${placed.sessions} ${placed.sessions === 1 ? "question" : "questions"}${partial}.${idle}`;
}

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
  /** Each session's share before a run exists, so the rows say what a press would do. */
  planned?: readonly { sessionId: string; share: bigint }[];
}): TimelineStep[] {
  const { progress, titleOf, collateral, planned = [] } = args;
  if (!progress?.subRuns.length) {
    return planned
      .filter((plan) => plan.share > 0n)
      .map((plan) => ({
        key: plan.sessionId,
        title: titleOf(plan.sessionId),
        subtitle: `${ownedAmount(plan.share, collateral.decimals)} ${collateral.symbol}`,
        view: "idle" as const,
      }));
  }
  return progress.subRuns.map((sub) => {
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
    const funded = progress.subRuns.some((sub) => sub.state === "settled" || sub.state === "partial");
    return { text: funded ? `${text} ${NOT_PLACED}` : text, tone: "error" };
  }
  const moved = progress?.subRuns.find((sub) => sub.state === "moved");
  if (moved) return { text: `Prices moved in ${titleOf(moved.sessionId)}.`, tone: "warning" };
  if (progress?.stage === "review") {
    return { text: "A grouped prediction did not finish.", tone: "warning" };
  }
  return notice ? { text: notice, tone: "neutral" } : null;
}

const SETUP_VIEW: Record<NonNullable<GroupSetup["wallet"]>, TimelineStep["view"]> = {
  pending: "idle",
  running: "running",
  success: "done",
  error: "failed",
};

/** The trade wallet and funds rows above the sessions', as the single-session popup shows them. */
export function groupSetupSteps(args: {
  progress: GroupPredictProgress | null;
  wallet: { address: string; deployed: boolean } | null;
  /** What the funds step moves into the trade wallet, in words; empty when nothing moves. */
  adding: string;
}): TimelineStep[] {
  const { progress, wallet, adding } = args;
  const setup = progress?.setup ?? {};
  const wait = progress ? (BUSY[progress.stage] ?? "") : "";
  const halted = progress?.stage === "halted";
  const walletRow: TimelineStep =
    wallet?.deployed || setup.wallet === "success"
      ? { key: "wallet", title: "Trade wallet", subtitle: wallet ? shortenAddress(wallet.address) : "", view: "done" }
      : {
          key: "wallet",
          title: "Create a trade wallet",
          subtitle: setup.wallet === "running" ? wait : "",
          view: setup.wallet ? SETUP_VIEW[setup.wallet] : "idle",
        };
  const fundsRow: TimelineStep = {
    key: "funds",
    title: "Add funds",
    subtitle: setup.funds === "running" ? wait : adding,
    view: setup.funds ? SETUP_VIEW[setup.funds] : halted || adding === "" ? "inactive" : "idle",
  };
  return [walletRow, fundsRow];
}

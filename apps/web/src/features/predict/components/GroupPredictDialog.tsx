"use client";

import { Disclosure } from "@/components/ui/Disclosure";
import { Modal } from "@/components/ui/Modal";
import { POPUP_FRAME, PopupCloseButton } from "@/components/ui/Popup";
import { PopupButton } from "@/components/ui/PopupButton";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { StatusCallout } from "@/components/ui/StatusCallout";
import type { PopupStatusLine } from "@/components/ui/StatusGlyph";
import { StepsTimeline, type TimelineStep } from "@/components/ui/StepsTimeline";

import { GroupShareReview, type GroupShareRow } from "./GroupShareReview";
import { PredictAmountSection, type PayTokenChoice } from "./PredictAmountSection";
import type { CreditsChoice } from "./PredictCreditsLine";
import { PredictList, type ListedEstimate } from "./PredictList";
import type { Funding } from "../utils/funding";

/** One question's estimates, listed under its title. */
export interface GroupEstimateSection {
  sessionId: string;
  title: string;
  estimates: ListedEstimate[];
}

export interface GroupPredictDialogProps {
  onClose: () => void;
  /** False while a send is open in the wallet or being read, where closing would hide it. */
  canClose: boolean;
  /** One per question with an estimate, in run order. */
  sections: GroupEstimateSection[];
  amount: bigint | undefined;
  onAmountChange: (amount: bigint | undefined) => void;
  /** The collateral; a grouped prediction takes no xDAI deposit. */
  token: PayTokenChoice;
  /** Null while the balances are still being read. */
  funding: Funding | null;
  collateral: { symbol: string; decimals: number };
  credits?: CreditsChoice;
  isFirstPrediction: boolean;
  isDisconnected?: boolean;
  /** The amount and shares are a run's, so neither can change. */
  isLocked: boolean;
  /** Said in place of the funding summary while locked. */
  lockedNote?: string;
  /** Each session's share of the amount; absent until there is an amount to share. */
  review?: { rows: GroupShareRow[]; total: bigint; shares: readonly bigint[]; onSharesChange: (s: bigint[]) => void };
  /** One row per session with a share, in the order its sub-run runs. */
  steps: TimelineStep[];
  stopped: boolean;
  status: PopupStatusLine | null;
  action: { text: string; busyText?: string; isDisabled: boolean; onPress: () => void };
  /** A quiet action beside the main one, such as throwing a stopped run away. */
  secondary?: { text: string; isDisabled: boolean; onPress: () => void };
}

/**
 * The grouped predict popup: the estimates of every session, one amount, its share per session before signing, then
 * one row per session's sub-run.
 */
export function GroupPredictDialog({
  onClose,
  canClose,
  sections,
  amount,
  onAmountChange,
  token,
  funding,
  collateral,
  credits,
  isFirstPrediction,
  isDisconnected,
  isLocked,
  lockedNote,
  review,
  steps,
  stopped,
  status,
  action,
  secondary,
}: GroupPredictDialogProps) {
  const count = sections.reduce((sum, section) => sum + section.estimates.length, 0);
  return (
    <Modal
      ariaLabel="Predict across the group"
      isOpen
      isDismissable={canClose}
      onOpenChange={(open) => (open || !canClose ? undefined : onClose())}
      className={POPUP_FRAME}
    >
      <div className="relative flex min-h-0 w-full flex-col">
        <div className="predict-header bg-fs-surface mb-2 flex h-8 shrink-0 items-center justify-between">
          <h2 className="text-fs-popup-text text-lg font-semibold tracking-[-0.01em]">Predict</h2>
          <PopupCloseButton label="Close" isDisabled={!canClose} onPress={onClose} />
        </div>

        <section data-panel="estimates" className="rounded-fs-panel bg-fs-popup-panel shrink-0 px-4 pt-3 pb-1.5">
          <h3 className="type-label text-fs-popup-text-2 font-medium tabular-nums">
            {`${count} ${count === 1 ? "estimate" : "estimates"}`}
          </h3>
          <ScrollFade fadeFrom="from-fs-popup-panel" fadeSize={32} className="mt-1 w-full max-h-56 max-sm:max-h-40">
            {sections.map((section) => (
              <Disclosure
                key={section.sessionId}
                glyph="chevron"
                title={
                  <span className="flex min-w-0 flex-col text-left">
                    <span className="text-fs-popup-text line-clamp-2 text-[13px] leading-5 font-medium">
                      {section.title}
                    </span>
                    <span className="text-fs-popup-text-3 text-xs leading-4 tabular-nums">
                      {`${section.estimates.length} ${section.estimates.length === 1 ? "estimate" : "estimates"}`}
                    </span>
                  </span>
                }
                buttonClassName="rounded-none border-0 bg-transparent px-0 py-2 hover:bg-transparent md:px-0"
                bodyClassName="p-0 pb-2 md:p-0 md:pb-2"
              >
                <PredictList selected={section.estimates} onRemove={() => {}} isReadOnly isFixed />
              </Disclosure>
            ))}
          </ScrollFade>
        </section>

        <ScrollFade className="min-h-32 w-full" cue="More below" minOverflow={1} fadeSize={40}>
          <div data-testid="predict-body" className="flex flex-col gap-3 pt-2">
            <PredictAmountSection
              amount={amount}
              onAmountChange={onAmountChange}
              tokens={[token]}
              token={token}
              onTokenChange={() => {}}
              funding={funding}
              collateral={collateral}
              isFirstPrediction={isFirstPrediction}
              isReadOnly={isLocked}
              isDisconnected={isDisconnected}
              note={isLocked ? lockedNote : undefined}
              credits={isLocked ? undefined : credits}
            />
            {review ? (
              <div className="rounded-fs-panel bg-fs-popup-panel px-4 py-3">
                <GroupShareReview
                  sessions={review.rows}
                  total={review.total}
                  shares={review.shares}
                  collateral={collateral}
                  onSharesChange={review.onSharesChange}
                  isReadOnly={isLocked}
                />
              </div>
            ) : null}
            {steps.length > 0 ? <StepsTimeline rows={steps} stopped={stopped} className="predict-steps" /> : null}
          </div>
        </ScrollFade>

        <StatusCallout status={status} />

        <div className="predict-footer bg-fs-surface sticky bottom-0 flex gap-2 pt-2 pb-4">
          {secondary ? (
            <div className="w-28 shrink-0">
              <PopupButton text={secondary.text} quiet isDisabled={secondary.isDisabled} onPress={secondary.onPress} />
            </div>
          ) : null}
          <PopupButton
            text={action.text}
            busyText={action.busyText}
            isDisabled={action.isDisabled}
            onPress={action.onPress}
          />
        </div>
      </div>
    </Modal>
  );
}

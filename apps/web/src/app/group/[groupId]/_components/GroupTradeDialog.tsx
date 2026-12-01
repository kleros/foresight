"use client";

import clsx from "clsx";

import type { GroupPredictionTrade, SessionDetail } from "@/features/sessions/types";

import { ExternalLink } from "@/components/ui/ExternalLink";
import { Modal } from "@/components/ui/Modal";
import { PopupCloseButton } from "@/components/ui/Popup";

import { formatLocalInstant } from "@/utils/date";

import { DEFAULT_CHAIN } from "@/config/chains";
import { explorerTxUrl } from "@/config/site";

import { OptionBlock } from "@/app/market/[parentMarket]/_components/TradeDetailDialog";

import { detailOf, questionCollateral } from "./groupTradeAmounts";

/** One group prediction per question: its collateral, transaction and each event's prices before and after. */
export function GroupTradeDialog({
  trade,
  trader,
  details,
  formatCollateral,
  onClose,
}: {
  trade: GroupPredictionTrade | null;
  /** "You", or the trader's short address. */
  trader: string;
  details: readonly SessionDetail[];
  formatCollateral: (value: number | null) => string;
  onClose: () => void;
}) {
  return (
    <Modal
      ariaLabel="Group prediction"
      isOpen={trade !== null}
      isDismissable
      onOpenChange={(open) => (open ? undefined : onClose())}
      className={clsx(
        "h-fit max-h-[calc(100dvh-32px)] w-[calc(100vw-2rem)] max-w-[520px] overflow-y-auto",
        "flex flex-col gap-4 p-5 sm:p-6",
        "fs-aurora rounded-fs-popup bg-fs-surface border border-(--fs-popup-edge) shadow-(--fs-popup-shadow)",
      )}
    >
      {trade ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-fs-popup-text text-lg font-semibold tracking-[-0.01em]">Prediction</h2>
              <p className="text-fs-popup-text-2 text-[13px] leading-[18px]">
                {trader} · {formatLocalInstant(new Date(trade.timestamp * 1000))}
              </p>
            </div>
            <PopupCloseButton isDisabled={false} onPress={onClose} />
          </div>
          {trade.questions.map((question) => {
            const detail = detailOf(details, question.session);
            const txUrl = explorerTxUrl(question.trade.transactionHash, DEFAULT_CHAIN);
            return (
              <section
                key={`${question.session}-${question.trade.id}`}
                aria-label={detail?.question ?? detail?.name ?? question.session}
                className="flex flex-col gap-2"
              >
                <div className="flex items-baseline justify-between gap-3">
                  {" "}
                  <h3 className="text-fs-popup-text min-w-0 text-sm font-semibold wrap-anywhere">
                    {detail?.question ?? detail?.name ?? question.session}
                  </h3>{" "}
                  <span className="text-fs-popup-text shrink-0 text-sm tabular-nums">
                    {formatCollateral(questionCollateral(details, question))}
                  </span>{" "}
                </div>
                {question.trade.options.map((option) => (
                  <OptionBlock
                    key={option.childMarket}
                    option={option}
                    scale={detail?.options.find((each) => each.market.toLowerCase() === option.childMarket)}
                  />
                ))}
                {txUrl ? <ExternalLink href={txUrl}>View transaction</ExternalLink> : null}
              </section>
            );
          })}
        </>
      ) : null}
    </Modal>
  );
}

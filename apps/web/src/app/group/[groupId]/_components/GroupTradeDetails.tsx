"use client";

import { useState } from "react";

import type { Address } from "viem";

import { PredictSummary } from "@/features/predict/components/PredictSummary";
import { optionNounSingular } from "@/features/sessions/utils/optionNoun";

import { usePricePreview } from "@/app/market/[parentMarket]/_components/usePricePreview";

import type { GroupPick } from "./groupPredict";

/**
 * One question's trades as its share would place them: the session popup's Details, priced against this question's
 * pools with its share as the collateral split.
 */
export function GroupTradeDetails({
  pick,
  share,
  tradeWallet,
  slippageBps,
  collateral,
}: {
  pick: GroupPick;
  share: bigint;
  tradeWallet: Address | undefined;
  slippageBps: number;
  collateral: { symbol: string; decimals: number };
}) {
  const [isOpen, setIsOpen] = useState(false);
  const preview = usePricePreview({
    session: pick.detail,
    selected: pick.selected,
    tradeWallet,
    collateralIn: share,
    slippageBps,
  });

  return (
    <div>
      <div className="flex items-center gap-2 pt-1">
        <span
          className="text-fs-popup-text-3 max-w-[70%] truncate text-xs leading-4 font-medium"
          title={pick.detail.question}
        >
          {pick.detail.question}
        </span>
        <span aria-hidden className="h-px flex-1 bg-(--fs-popup-line)" />
      </div>
      <PredictSummary
        selected={pick.selected}
        preview={preview.moves}
        collateral={collateral}
        mint={share > 0n ? { amount: share, noun: optionNounSingular(pick.detail.itemName) } : undefined}
        isOpen={isOpen}
        onToggle={() => setIsOpen((open) => !open)}
        isPricing={!preview.ready && !preview.failed}
        slippage={{ tradeBps: slippageBps }}
      />
    </div>
  );
}

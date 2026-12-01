"use client";

import { useEffect, useState } from "react";

import { useQueries } from "@tanstack/react-query";
import type { Address } from "viem";

import { PredictSummary } from "@/features/predict/components/PredictSummary";
import type { ShareSlice } from "@/features/predict/flow/group";
import { previewCreditsSwap } from "@/features/predict/flow/plan";
import type { CreditsSwapPreview } from "@/features/predict/flow/types";
import { sliceSplit, type ShownPricing } from "@/features/predict/run/groupHeld";
import { createPredictReader } from "@/features/predict/run/reader";
import { optionNounSingular } from "@/features/sessions/utils/optionNoun";

import { createLensExactInputQuoter } from "@/lib/swap/lens";
import { publicClient } from "@/lib/web3/public-client";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import { creditsRoute } from "@/config/contracts";

import { usePricePreview } from "@/app/market/[parentMarket]/_components/usePricePreview";

import type { GroupPick } from "./groupPredict";

export interface CreditsQuote {
  quote?: CreditsSwapPreview;
  /** No quote could be had, or no route swaps the credits. */
  failed: boolean;
}

/**
 * Each slice's credits swap as a run spending its credits would make it now, in slice order; none where a slice
 * spends no credits. One quote per distinct amount, keyed as `useCreditsSwapPreview`.
 */
export function useCreditsQuotes(args: {
  slices: readonly ShareSlice[] | undefined;
  /** Any member's session, whose reader quotes the swap; the swap itself is the group's collateral's. */
  sessionId: string;
  collateral: Address;
  tradeWallet: Address | undefined;
  creditsBps: number;
}): CreditsQuote[] {
  const { slices = [], sessionId, collateral, tradeWallet, creditsBps } = args;
  const route = creditsRoute(collateral, DEFAULT_CHAIN_ID);
  const amounts = [...new Set(slices.flatMap((slice) => (slice.credits > 0n ? [slice.credits.toString()] : [])))];
  const results = useQueries({
    queries: amounts.map((amount) => ({
      queryKey: ["credits-swap-preview", collateral, tradeWallet, amount, creditsBps],
      queryFn: () =>
        previewCreditsSwap({ collateral, executor: tradeWallet!, credits: route }, BigInt(amount), creditsBps, {
          reader: createPredictReader({ client: publicClient, sessionId, collateral, credits: route }),
          creditsQuoter: createLensExactInputQuoter(publicClient, DEFAULT_CHAIN_ID as 100),
        }),
      enabled: route !== null && tradeWallet !== undefined,
    })),
  });
  return slices.map((slice) => {
    if (slice.credits === 0n) return { failed: false };
    const result = results[amounts.indexOf(slice.credits.toString())];
    return { quote: result?.data, failed: route === null || Boolean(result?.isError) };
  });
}

/**
 * One question's trades as its slice would place them: the session popup's Details, priced against this question's
 * pools at what the slice splits. What it shows is reported through `onShown`, for the run to be held to.
 */
export function GroupTradeDetails({
  pick,
  slice,
  credits,
  tradeWallet,
  slippage,
  collateral,
  onShown,
}: {
  pick: GroupPick;
  slice: ShareSlice;
  credits: CreditsQuote;
  tradeWallet: Address | undefined;
  slippage: { tradeBps: number; creditsBps: number };
  collateral: { symbol: string; decimals: number };
  onShown: (sessionId: string, shown: ShownPricing | undefined) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const split = sliceSplit(slice, credits.quote);
  const preview = usePricePreview({
    session: pick.detail,
    selected: pick.selected,
    tradeWallet,
    collateralIn: split,
    slippageBps: slippage.tradeBps,
  });

  const sessionId = pick.detail.id;
  useEffect(() => {
    onShown(sessionId, {
      slice,
      tradeBps: slippage.tradeBps,
      creditsBps: slippage.creditsBps,
      ...(preview.ready ? { plans: preview.plans } : {}),
      ...(credits.quote ? { credits: credits.quote } : {}),
    });
    return () => onShown(sessionId, undefined);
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
        mint={
          split !== undefined && split > 0n
            ? {
                amount: split,
                noun: optionNounSingular(pick.detail.itemName),
                ...(slice.credits > 0n ? { isEstimated: true as const } : {}),
              }
            : undefined
        }
        creditsSwap={slice.credits > 0n && credits.quote ? { credits: slice.credits, preview: credits.quote } : undefined}
        isOpen={isOpen}
        onToggle={() => setIsOpen((open) => !open)}
        isPricing={!preview.ready && !preview.failed && !credits.failed}
        slippage={{ tradeBps: slippage.tradeBps, ...(slice.credits > 0n ? { creditsBps: slippage.creditsBps } : {}) }}
      />
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";

import { useQueries } from "@tanstack/react-query";
import type { Address } from "viem";

import type { ListedEstimate, PriceMove } from "@/features/predict/components/PredictList";
import { PredictSummary } from "@/features/predict/components/PredictSummary";
import type { ShareSlice } from "@/features/predict/flow/group";
import { previewCreditsSwap } from "@/features/predict/flow/plan";
import type { CreditsSwapPreview, HeldTo, MovedPlans, ShownPlans, ShownQuotes } from "@/features/predict/flow/types";
import { sliceSplit, type ShownPricing } from "@/features/predict/run/groupHeld";
import { createPredictReader } from "@/features/predict/run/reader";
import type { SelectedEstimate } from "@/features/predict/types";
import { withQuotes } from "@/features/predict/utils/plan";
import type { SessionDetail } from "@/features/sessions/types";
import { optionNounSingular } from "@/features/sessions/utils/optionNoun";

import { createLensExactInputQuoter } from "@/lib/swap/lens";
import { publicClient } from "@/lib/web3/public-client";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import { creditsRoute } from "@/config/contracts";

import { toPriceMove, usePricePreview } from "@/app/market/[parentMarket]/_components/usePricePreview";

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

/** Where a question's pools stand for Predict: still being read, read, or the read failed. */
export type PriceState = "pricing" | "ready" | "failed";

/** A session stopped at moved: what the driver found, and what it was held to. */
export interface MovedShown {
  moved: MovedPlans;
  held: HeldTo | undefined;
  /** Batches of this session that settled before the stop; only the first mints and swaps credits. */
  batchesDone: number;
  /** The child markets, lowercased, of the batches still to land. */
  unsettled?: readonly string[];
}

/** True when a confirm at `moved` trades `market`: in the stopped batch or a batch still to land. */
const confirms = ({ moved, unsettled }: MovedShown, market: string) =>
  market in moved.plans || (unsettled?.includes(market) ?? false);

const quotedPlans = (plans: ShownPlans, quotes: ShownQuotes | undefined): ShownPlans =>
  Object.fromEntries(
    Object.entries(plans).map(([key, plan]) => [key, quotes?.[key] ? withQuotes(plan, quotes[key]) : plan]),
  );

/** Each option's move as the moved plans give it, a changed one with its held plan as `was`; others keep `base`'s. */
function movedMoves(
  base: Record<string, PriceMove>,
  underlying: Record<string, bigint>,
  options: SessionDetail["options"],
  { moved, held }: MovedShown,
): Record<string, PriceMove> {
  const changed = moved.markets.map((market) => market.toLowerCase());
  const was = held?.plans && quotedPlans(held.plans, held.quotes);
  const moves = { ...base };
  for (const [key, trades] of Object.entries(quotedPlans(moved.plans, moved.quotes))) {
    const scale = options.find((option) => option.market.toLowerCase() === key);
    if (!scale) continue;
    const before = changed.includes(key) ? was?.[key] : undefined;
    const beforeMove = before && toPriceMove(before, scale, 0n);
    moves[key] = {
      ...toPriceMove(trades, scale, underlying[key] ?? 0n),
      ...(beforeMove ? { was: { from: beforeMove.from, to: beforeMove.to } } : {}),
    };
  }
  return moves;
}

function QuestionRule({ question }: { question: string }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="text-fs-popup-text-3 max-w-[70%] truncate text-xs leading-4 font-medium" title={question}>
        {question}
      </span>
      <span aria-hidden className="h-px flex-1 bg-(--fs-popup-line)" />
    </div>
  );
}

/** `listed` as `usePricePreview` takes it, which plans from each estimate's scale and value alone. */
const toPriced = (listed: readonly ListedEstimate[]): SelectedEstimate[] =>
  listed.map((estimate) => ({ marketEstimate: estimate.value, direction: "higher", ...estimate }));

/**
 * One question's Details, priced at what its slice splits and reported through `onShown` for the run to be held to.
 * At a moved stop it shows `moved`, which is what a confirm signs, unfolded at its first changed figure.
 */
export function GroupTradeDetails({
  pick,
  listed,
  slice,
  credits,
  tradeWallet,
  slippage,
  collateral,
  moved,
  onShown,
  onPriced,
}: {
  pick: GroupPick;
  /** The estimates listed and priced in place of the pick's, as a stored run froze them. */
  listed?: ListedEstimate[];
  slice: ShareSlice;
  credits: CreditsQuote;
  tradeWallet: Address | undefined;
  slippage: { tradeBps: number; creditsBps: number };
  collateral: { symbol: string; decimals: number };
  moved?: MovedShown;
  onShown: (sessionId: string, shown: ShownPricing | undefined) => void;
  onPriced: (sessionId: string, state: PriceState | undefined) => void;
}) {
  const isMoved = moved !== undefined;
  const [isOpen, setIsOpen] = useState(isMoved);
  const [wasMoved, setWasMoved] = useState(isMoved);
  if (isMoved !== wasMoved) {
    setWasMoved(isMoved);
    if (isMoved) setIsOpen(true);
  }
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isMoved) return;
    const unfold = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fs-dur-enter")) || 0;
    const timer = setTimeout(() => {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      bodyRef.current
        ?.querySelector("[data-testid=market-was], [data-testid=credits-was]")
        ?.scrollIntoView?.({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    }, unfold);
    return () => clearTimeout(timer);
  }, [isMoved]);
  const swap = moved ? (moved.moved.credits ?? moved.held?.credits) : credits.quote;
  const split = sliceSplit(slice, swap);
  const laterBatch = (moved?.batchesDone ?? 0) > 0;
  const preview = usePricePreview({
    session: pick.detail,
    selected: listed ? toPriced(listed) : pick.selected,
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
  const priced: PriceState = preview.failed ? "failed" : preview.ready ? "ready" : "pricing";
  useEffect(() => onPriced(sessionId, priced), [sessionId, priced, onPriced]);
  useEffect(() => () => onPriced(sessionId, undefined), [sessionId, onPriced]);

  return (
    <div ref={bodyRef}>
      <QuestionRule question={pick.detail.question} />
      <PredictSummary
        selected={
          moved && laterBatch
            ? (listed ?? pick.selected).filter((estimate) => confirms(moved, estimate.scale.market.toLowerCase()))
            : (listed ?? pick.selected)
        }
        preview={moved ? movedMoves(preview.moves, preview.held, pick.detail.options, moved) : preview.moves}
        collateral={collateral}
        mint={
          !laterBatch && split !== undefined && split > 0n
            ? {
                amount: split,
                noun: optionNounSingular(pick.detail.itemName),
                ...(slice.credits > 0n ? { isEstimated: true as const } : {}),
              }
            : undefined
        }
        creditsSwap={
          !laterBatch && slice.credits > 0n && swap
            ? {
                credits: slice.credits,
                preview: swap,
                ...(moved?.moved.credits && moved.held?.credits ? { was: moved.held.credits } : {}),
              }
            : undefined
        }
        isOpen={isOpen}
        onToggle={() => setIsOpen((open) => !open)}
        isPricing={!moved && !preview.ready && !preview.failed && !credits.failed}
        slippage={{ tradeBps: slippage.tradeBps, ...(slice.credits > 0n ? { creditsBps: slippage.creditsBps } : {}) }}
      />
    </div>
  );
}

/** A stored run's question as Resume holds it: its credits swap, which Resume is held to, and the estimates it places. */
export function GroupResumeDetails({
  session,
  listed,
  slice,
  credits,
  slippage,
  collateral,
}: {
  session: SessionDetail;
  listed: ListedEstimate[];
  slice: ShareSlice;
  credits: CreditsQuote;
  slippage: { tradeBps: number; creditsBps: number };
  collateral: { symbol: string; decimals: number };
}) {
  const [isOpen, setIsOpen] = useState(false);
  const split = sliceSplit(slice, credits.quote);
  return (
    <div>
      <QuestionRule question={session.question} />
      <PredictSummary
        selected={listed}
        collateral={collateral}
        mint={
          split !== undefined && split > 0n
            ? { amount: split, noun: optionNounSingular(session.itemName), isEstimated: true }
            : undefined
        }
        creditsSwap={credits.quote ? { credits: slice.credits, preview: credits.quote } : undefined}
        isOpen={isOpen}
        onToggle={() => setIsOpen((open) => !open)}
        isPricing={!credits.quote && !credits.failed}
        slippage={slippage}
      />
    </div>
  );
}

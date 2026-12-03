"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";

import { GroupPredictDialog, type GroupEstimateSection } from "@/features/predict/components/GroupPredictDialog";
import type { PayTokenChoice } from "@/features/predict/components/PredictAmountSection";
import {
  GroupSharesError,
  GroupWalletError,
  shareSlices,
  splitShares,
  type GroupRequest,
  type ShareSlice,
} from "@/features/predict/flow/group";
import { useGroupPredictRun, type GroupPredictRunInput } from "@/features/predict/hooks/useGroupPredictRun";
import type { GroupHeldTo, SubRunProgress } from "@/features/predict/run/groupDriver";
import { groupHeldTo, sliceSplit, type ShownPricing } from "@/features/predict/run/groupHeld";
import { readJournal } from "@/features/predict/run/groupJournal";
import { predictGroupFlowId, predictRunStore } from "@/features/predict/run/interrupted";
import { useSlippageStore } from "@/features/predict/stores/slippageStore";
import { fundingRequest, shownAmount } from "@/features/predict/utils/funding";
import { CREDITS_UNAVAILABLE, fundsToAdd } from "@/features/predict/utils/predictSteps";
import { resolveSlippage } from "@/features/predict/utils/slippage";
import { groupTradesKeyPrefix } from "@/features/sessions/api/getGroupTrades";
import { sessionChartKey } from "@/features/sessions/api/getSessionChart";
import { refreshSessionAfterTrade } from "@/features/sessions/api/getSessionStats";
import { useIndexerLagUnread } from "@/features/sessions/api/indexerLagQuery";
import { executorKey, useExecutor } from "@/features/trade-executor/api/getExecutor";
import { fundsKeyPrefix } from "@/features/trade-executor/api/getFunds";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import { creditsRoute, gnosisRouterAddress, sDaiDepositRoute, tradeExecutorFactoryAddress } from "@/config/contracts";

import { toSavedEstimates } from "@/app/market/[parentMarket]/_components/toPredictOptions";
import { usePredictFunding } from "@/app/market/[parentMarket]/_components/usePredictFunding";

import { placedOf, shareRows, toGroupMembers, type GroupPick, type GroupPlaced } from "./groupPredict";
import {
  closeDiscards,
  groupSetupSteps,
  groupStatusLine,
  groupSteps,
  LAG_UNREAD,
  mainAction,
  PRICES_FAILED,
  RESUME_CREDITS_UNPRICED,
  SYNCING,
} from "./groupPredictCopy";
import {
  GroupResumeDetails,
  GroupTradeDetails,
  useCreditsQuotes,
  type CreditsQuote,
  type PriceState,
} from "./GroupTradeDetails";
import type { MemberRead } from "./MemberEvents";

/** What a run started on this page was held to. It outlives the popup, so a run reopened on the page resumes held to it. */
export interface HeldRun {
  flowId: string;
  /** The stored request's, once the run has written it. */
  startedAt?: number;
  held: GroupHeldTo;
}

/** The sub-run has not landed its first batch, which carries its credits swap. */
const spendsCreditsStill = (sub: SubRunProgress): boolean =>
  sub.state === "pending" ||
  ((sub.state === "running" || sub.state === "halted" || sub.state === "moved") && sub.batchesDone === 0);

/**
 * Everything behind the group's Predict, mounted only once it is pressed: the funding, the shares, the group run and
 * its popup.
 */
export function GroupPredictRunner({
  groupId,
  picks,
  reads,
  indexerBehind,
  heldRun,
  onClose,
  onPlaced,
}: {
  groupId: string;
  /** Every member, in group order. */
  picks: readonly GroupPick[];
  /** The members' latest reads, by session id; a send is refused once its session stops trading. */
  reads: Readonly<Record<string, MemberRead | undefined>>;
  /** The indexer trails the chain or is unread; Predict waits for it. */
  indexerBehind: boolean;
  heldRun: MutableRefObject<HeldRun | undefined>;
  onClose: () => void;
  onPlaced: (placed: GroupPlaced) => void;
}) {
  const { address: owner, chainId } = useAccount();
  const queryClient = useQueryClient();
  const executor = useExecutor();
  const tradeWallet = executor.data?.predicted;
  const first = picks[0]!.detail;
  const collateralToken = first.collateralToken!;
  const collateral = { symbol: first.collateralSymbol ?? "sDAI", decimals: first.collateralDecimals ?? 18 };
  const token: PayTokenChoice = { id: "collateral", ...collateral };

  const [amount, setAmount] = useState<bigint>();
  const [useCredits, setUseCredits] = useState(true);
  const { funding, credits } = usePredictFunding({
    owner,
    tradeWallet,
    collateral: collateralToken,
    token: "collateral",
    amount: amount ?? 0n,
    useCredits,
  });
  const slippage = resolveSlippage(useSlippageStore((state) => state.settings));

  const rows = shareRows(picks);
  const moved = rows.map((row) => row.moved);
  const total = funding?.collateralIn ?? 0n;
  const shareKey = `${total}:${moved.join()}`;
  const [edited, setEdited] = useState<{ key: string; shares: bigint[] }>();
  const shares =
    edited?.key === shareKey
      ? edited.shares
      : total > 0n && moved.some((count) => count > 0)
        ? splitShares(total, moved)
        : undefined;
  const liveSlices = shares && shareSlices(shares, funding?.creditsIn ?? 0n);
  /** What each question's Details showed, by session id; read when Predict is pressed. */
  const shown = useRef<Record<string, ShownPricing | undefined>>({});
  const onShown = useCallback((sessionId: string, pricing: ShownPricing | undefined) => {
    shown.current[sessionId] = pricing;
  }, []);
  /** Each session's split as shown when Predict was pressed, for what the success popup says was placed. */
  const pressedSplits = useRef<Record<string, bigint | undefined>>(undefined);
  const pressedSlices = useRef<Record<string, ShareSlice>>({});
  const [priced, setPriced] = useState<Readonly<Record<string, PriceState>>>({});
  const onPriced = useCallback((sessionId: string, state: PriceState | undefined) => {
    setPriced((now) => {
      if (now[sessionId] === state) return now;
      const { [sessionId]: _, ...rest } = now;
      return state === undefined ? rest : { ...rest, [sessionId]: state };
    });
  }, []);
  const lagUnread = useIndexerLagUnread();

  const router = gnosisRouterAddress(DEFAULT_CHAIN_ID);
  const factory = tradeExecutorFactoryAddress(DEFAULT_CHAIN_ID);
  const members = () => {
    if (!owner) throw new GroupWalletError("No wallet is connected.");
    if (!tradeWallet || !factory || !router) throw new Error("No trade wallet is known on Gnosis.");
    return toGroupMembers(picks, {
      chainId: DEFAULT_CHAIN_ID,
      owner,
      executor: tradeWallet,
      factory,
      router,
      collateral: collateralToken,
      sDaiAdapter: sDaiDepositRoute(collateralToken, DEFAULT_CHAIN_ID)?.sDaiAdapter ?? null,
      credits: creditsRoute(collateralToken, DEFAULT_CHAIN_ID),
    });
  };
  const live = useRef({ members, funding, shares, slippage, reads });
  live.current = { members, funding, shares, slippage, reads };

  const input: GroupPredictRunInput | null =
    owner && chainId === DEFAULT_CHAIN_ID && router && factory && tradeWallet
      ? {
          groupId,
          owner,
          collateral: collateralToken,
          credits: creditsRoute(collateralToken, DEFAULT_CHAIN_ID),
          members: () => live.current.members(),
          request: (): GroupRequest => {
            const { funding: shown, shares: split, slippage: settings } = live.current;
            if (!shown || !split) throw new GroupSharesError("There is no amount to share.");
            const startedAt = Math.floor(Date.now() / 1000);
            const kept = heldRun.current;
            if (kept && kept.startedAt === undefined) kept.startedAt = startedAt;
            return { ...fundingRequest(shown, false), shares: split, slippage: settings, startedAt };
          },
          maySend: (sessionId) => Promise.resolve(live.current.reads[sessionId]?.status === "trading"),
        }
      : null;
  const { driver, progress } = useGroupPredictRun(input);

  useEffect(() => {
    driver?.recover();
  }, [driver]);

  const stage = progress?.stage ?? "idle";
  const recovered = progress?.recovered;
  const flowId = owner ? predictGroupFlowId(groupId, owner) : undefined;
  const journal = flowId ? readJournal(predictRunStore(), flowId) : null;
  const stored = journal !== null;
  const isRunning = stage === "quoting" || stage === "signing" || stage === "confirming";
  const heldAtPress = !recovered && (isRunning || stage === "moved" || (stage === "halted" && stored));
  const slices = heldAtPress
    ? liveSlices?.map((slice, index) => pressedSlices.current[rows[index]!.sessionId] ?? slice)
    : liveSlices;
  const creditsQuotes = useCreditsQuotes({
    slices,
    sessionId: first.id,
    collateral: collateralToken,
    tradeWallet,
    creditsBps: slippage.creditsBps,
  });
  const creditsFailed = creditsQuotes.some((each) => each.failed);
  const kept = heldRun.current;
  const remembered =
    kept && kept.flowId === flowId && (!recovered || kept.startedAt === recovered.startedAt) ? kept.held : undefined;

  const recoveredSlices: Record<string, ShareSlice> = {};
  if (recovered && journal && journal !== "invalid") {
    for (const [index, slice] of shareSlices(recovered.shares, recovered.creditsToSpend).entries()) {
      const member = journal.snapshot.members[index];
      if (member) recoveredSlices[member.sessionId] = slice;
    }
  }
  const reviewed = recovered
    ? (progress?.subRuns ?? []).filter(
        (sub) => spendsCreditsStill(sub) && (recoveredSlices[sub.sessionId]?.credits ?? 0n) > 0n,
      )
    : [];
  const reviewQuotes = useCreditsQuotes({
    slices: remembered ? [] : reviewed.map((sub) => recoveredSlices[sub.sessionId]!),
    sessionId: first.id,
    collateral: collateralToken,
    tradeWallet,
    creditsBps: recovered?.slippage.creditsBps ?? slippage.creditsBps,
  });
  /** What Resume holds each reviewed session's credits swap to: the swap as Details showed it, else as quoted now. */
  const resumeCredits = (index: number): CreditsQuote => {
    if (!remembered) return reviewQuotes[index] ?? { failed: false };
    const shown = remembered[reviewed[index]!.sessionId]?.credits;
    return shown ? { quote: shown, failed: false } : { failed: true };
  };
  const reviewHeld: GroupHeldTo = Object.fromEntries(
    reviewed.map((sub, index) => {
      const quote = reviewQuotes[index]?.quote;
      return [sub.sessionId, quote ? { credits: quote } : {}];
    }),
  );
  /** Resume first reads a send whose outcome is unread, so it goes on without a credits quote. */
  const checksSend = Boolean(progress?.checksSend);
  const resumePriced = remembered !== undefined || checksSend || reviewQuotes.every((each) => each.quote !== undefined);
  const resumeUnpriced = !remembered && !checksSend && reviewQuotes.some((each) => each.failed);
  /** What a resume or retry holds the run to: what was shown, with each live sub-run's own hold, a confirm included. */
  const heldNow = (): GroupHeldTo | undefined => {
    const base = remembered ?? (recovered ? reviewHeld : undefined);
    const live = Object.fromEntries(
      (progress?.subRuns ?? []).flatMap((sub) => (sub.held ? [[sub.sessionId, sub.held]] : [])),
    );
    return base || Object.keys(live).length > 0 ? { ...base, ...live } : undefined;
  };

  useEffect(() => {
    const run = heldRun.current;
    if (!run || run.flowId !== flowId || !progress) return;
    for (const sub of progress.subRuns) if (sub.held) run.held = { ...run.held, [sub.sessionId]: sub.held };
  }, [progress, heldRun, flowId]);

  useEffect(() => {
    if (stage === "halted" || stage === "complete") {
      void queryClient.invalidateQueries({ queryKey: fundsKeyPrefix });
      void queryClient.invalidateQueries({ queryKey: executorKey(owner) });
    }
    if (stage !== "complete" || !progress) return;
    const history = { queryKey: [...groupTradesKeyPrefix, groupId] };
    void queryClient.invalidateQueries(history);
    void Promise.allSettled(
      picks.map((pick) => {
        void queryClient.invalidateQueries({ queryKey: sessionChartKey(pick.detail.id) });
        return refreshSessionAfterTrade(queryClient, pick.detail.id);
      }),
    ).then(() => queryClient.invalidateQueries(history));
    const splits = progress.recovered
      ? progress.recovered.creditsToSpend > 0n
        ? {}
        : undefined
      : pressedSplits.current;
    heldRun.current = undefined;
    driver?.reset();
    onPlaced(placedOf(progress, picks, { symbol: collateral.symbol, decimals: collateral.decimals }, splits));
  }, [
    stage,
    progress,
    picks,
    driver,
    owner,
    groupId,
    queryClient,
    onPlaced,
    collateral.symbol,
    collateral.decimals,
    heldRun,
  ]);

  const titleOf = (sessionId: string) =>
    picks.find((pick) => pick.detail.id === sessionId)?.detail.question ?? "A question";
  const syncing = indexerBehind;
  const over = funding !== null && amount !== undefined && amount > funding.available;
  const pricesFailed = Object.values(priced).includes("failed");
  const mainButton = mainAction({
    progress,
    ready: input !== null && !over && shares !== undefined,
    stored,
    indexerBehind: syncing,
  });
  const action = mainButton.kind === "resume" && !resumePriced ? { ...mainButton, isDisabled: true } : mainButton;
  const isLocked = isRunning || Boolean(recovered) || stage === "moved" || (stage === "halted" && stored);

  const press = () => {
    if (!driver) return;
    if (action.kind === "start") {
      const sessions = rows.map((row, index) => ({
        sessionId: row.sessionId,
        slice: slices?.[index] ?? { share: 0n, cash: 0n, credits: 0n },
      }));
      const held = groupHeldTo(sessions, shown.current, slippage);
      pressedSlices.current = Object.fromEntries(sessions.map(({ sessionId, slice }) => [sessionId, slice]));
      pressedSplits.current = Object.fromEntries(
        sessions.map(({ sessionId, slice }) => [sessionId, sliceSplit(slice, held[sessionId]?.credits)]),
      );
      if (flowId) heldRun.current = { flowId, held };
      driver.start(held);
    } else if (action.kind === "confirm") {
      const stop = progress?.subRuns.find((sub) => sub.state === "moved");
      const slice = stop && pressedSlices.current[stop.sessionId];
      if (stop?.moved?.credits && slice && pressedSplits.current) {
        pressedSplits.current = { ...pressedSplits.current, [stop.sessionId]: sliceSplit(slice, stop.moved.credits) };
      }
      driver.confirm();
    } else if (action.kind === "resume") {
      const held = heldNow() ?? {};
      if (recovered && flowId && !remembered) heldRun.current = { flowId, startedAt: recovered.startedAt, held };
      driver.resume(held);
    } else if (action.kind === "retry") driver.retry(heldNow());
  };

  const discard = () => {
    heldRun.current = undefined;
    driver?.reset();
  };

  const close = () => {
    if (closeDiscards(stage, stored)) discard();
    onClose();
  };

  const sections: GroupEstimateSection[] = picks
    .map((pick) => ({
      sessionId: pick.detail.id,
      title: pick.detail.question,
      estimates: pick.selected.map(({ scale, value }) => ({ scale, value })),
    }))
    .filter((section) => section.estimates.length > 0);
  const recoveredTotal = recovered ? recovered.collateralIn + recovered.creditsToSpend : undefined;
  const storedSections = recovered && flowId ? recoveredSections(picks, flowId) : [];
  const movedStop = progress?.subRuns.find((sub) => sub.state === "moved");

  const detailsOf = (pick: GroupPick) => {
    const sessionId = pick.detail.id;
    const index = rows.findIndex((row) => row.sessionId === sessionId);
    const stop = movedStop?.sessionId === sessionId ? movedStop.moved : undefined;
    const slice = recovered ? recoveredSlices[sessionId] : stop ? pressedSlices.current[sessionId] : slices?.[index];
    if (!slice || slice.share === 0n || (recovered && !stop) || (!stop && pick.selected.length === 0)) return null;
    return (
      <GroupTradeDetails
        key={sessionId}
        pick={pick}
        {...(recovered ? { listed: storedSections.find((each) => each.sessionId === sessionId)?.estimates ?? [] } : {})}
        slice={slice}
        credits={recovered ? { failed: false } : (creditsQuotes[index] ?? { failed: false })}
        tradeWallet={tradeWallet}
        slippage={recovered?.slippage ?? slippage}
        collateral={collateral}
        {...(stop && movedStop
          ? {
              moved: {
                moved: stop,
                held: movedStop.held,
                batchesDone: movedStop.batchesDone,
                ...(movedStop.unsettled ? { unsettled: movedStop.unsettled } : {}),
              },
            }
          : {})}
        onShown={onShown}
        onPriced={onPriced}
      />
    );
  };
  const resumeDetails = reviewed.map((sub, index) => {
    const pick = picks.find((each) => each.detail.id === sub.sessionId);
    return pick ? (
      <GroupResumeDetails
        key={sub.sessionId}
        session={pick.detail}
        listed={storedSections.find((each) => each.sessionId === sub.sessionId)?.estimates ?? []}
        slice={recoveredSlices[sub.sessionId]!}
        credits={resumeCredits(index)}
        slippage={recovered!.slippage}
        collateral={collateral}
      />
    ) : null;
  });

  return (
    <GroupPredictDialog
      onClose={close}
      canClose={!isRunning || stage === "confirming"}
      sections={recovered ? storedSections : sections}
      amount={recoveredTotal ?? amount}
      onAmountChange={setAmount}
      token={token}
      funding={funding}
      collateral={collateral}
      credits={
        credits.state === "none" ? undefined : { offer: credits, isUsing: useCredits, onUsingChange: setUseCredits }
      }
      isFirstPrediction
      isDisconnected={owner === undefined}
      isLocked={isLocked}
      lockedNote={recovered ? "Locked to this prediction's amount." : undefined}
      review={
        shares && !recovered
          ? {
              rows,
              total,
              shares,
              splits: slices?.map((slice, index) => {
                const stop = movedStop?.sessionId === rows[index]?.sessionId ? movedStop : undefined;
                const swap = stop ? (stop.moved?.credits ?? stop.held?.credits) : creditsQuotes[index]?.quote;
                return slice.credits > 0n
                  ? { amount: sliceSplit(slice, swap), isEstimated: true }
                  : { amount: slice.share, isEstimated: false };
              }),
              onSharesChange: (next) => setEdited({ key: shareKey, shares: next }),
            }
          : undefined
      }
      details={
        isRunning
          ? undefined
          : recovered && !movedStop
            ? resumeDetails
            : recovered || shares
              ? picks.map(detailsOf)
              : undefined
      }
      steps={[
        ...groupSetupSteps({
          progress,
          wallet: tradeWallet ? { address: tradeWallet, deployed: Boolean(executor.data?.deployed) } : null,
          adding: addingText(fundsToAdd(over ? null : funding, token, collateral)),
        }),
        ...groupSteps({
          progress,
          titleOf,
          collateral,
          planned: rows.map((row, index) => ({ sessionId: row.sessionId, share: shares?.[index] ?? 0n })),
        }),
      ]}
      stopped={stage === "halted"}
      status={
        stage === "review" && resumeUnpriced
          ? { text: RESUME_CREDITS_UNPRICED, tone: "warning" }
          : groupStatusLine({
              progress,
              titleOf,
              notice: !owner
                ? "Connect a wallet to predict."
                : chainId !== DEFAULT_CHAIN_ID
                  ? "Switch to Gnosis to predict."
                  : syncing && action.kind === "start"
                    ? lagUnread
                      ? LAG_UNREAD
                      : SYNCING
                    : pricesFailed && action.kind === "start"
                      ? PRICES_FAILED
                      : creditsFailed && action.kind === "start"
                        ? CREDITS_UNAVAILABLE
                        : undefined,
            })
      }
      action={{ ...action, onPress: press }}
      secondary={
        action.kind === "resume" || (stage === "halted" && stored)
          ? { text: "Discard", isDisabled: !progress?.mayDiscard, onPress: discard }
          : undefined
      }
    />
  );
}

/** A stored run's estimates per question, from the options its members froze. */
function recoveredSections(picks: readonly GroupPick[], groupFlowId: string): GroupEstimateSection[] {
  const stored = readJournal(predictRunStore(), groupFlowId);
  if (!stored || stored === "invalid") return [];
  return stored.snapshot.members.flatMap((member) => {
    const pick = picks.find((each) => each.detail.id === member.sessionId);
    return pick
      ? [
          {
            sessionId: pick.detail.id,
            title: pick.detail.question,
            estimates: toSavedEstimates(pick.detail, [...member.options]),
          },
        ]
      : [];
  });
}

/** The funds row's words: the credits and the collateral the trade wallet takes in. */
const addingText = (add: ReturnType<typeof fundsToAdd>): string =>
  [
    ...(add.credits ? [`${shownAmount(add.credits, 18)} credits`] : []),
    ...(add.toAdd > 0n ? [`${shownAmount(add.toAdd, add.decimals)} ${add.symbol}`] : []),
  ].join(" + ");

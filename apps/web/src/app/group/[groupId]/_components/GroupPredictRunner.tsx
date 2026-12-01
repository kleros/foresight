"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
} from "@/features/predict/flow/group";
import { useGroupPredictRun, type GroupPredictRunInput } from "@/features/predict/hooks/useGroupPredictRun";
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
  SYNCING,
} from "./groupPredictCopy";
import { GroupTradeDetails, useCreditsQuotes } from "./GroupTradeDetails";
import type { MemberRead } from "./MemberEvents";

/**
 * Everything behind the group's Predict, mounted only once it is pressed: the funding, the shares, the group run and
 * its popup.
 */
export function GroupPredictRunner({
  groupId,
  picks,
  reads,
  indexerBehind,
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
  const slices = shares && shareSlices(shares, funding?.creditsIn ?? 0n);
  const creditsQuotes = useCreditsQuotes({
    slices,
    sessionId: first.id,
    collateral: collateralToken,
    tradeWallet,
    creditsBps: slippage.creditsBps,
  });
  const creditsFailed = creditsQuotes.some((each) => each.failed);
  /** What each question's Details showed, by session id; read when Predict is pressed. */
  const shown = useRef<Record<string, ShownPricing | undefined>>({});
  const onShown = useCallback((sessionId: string, pricing: ShownPricing | undefined) => {
    shown.current[sessionId] = pricing;
  }, []);
  /** Each session's split as shown when Predict was pressed, for what the success popup says was placed. */
  const pressedSplits = useRef<Record<string, bigint | undefined>>(undefined);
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
            return {
              ...fundingRequest(shown, false),
              shares: split,
              slippage: settings,
              startedAt: Math.floor(Date.now() / 1000),
            };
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

  useEffect(() => {
    if (stage === "halted" || stage === "complete") {
      void queryClient.invalidateQueries({ queryKey: fundsKeyPrefix });
      void queryClient.invalidateQueries({ queryKey: executorKey(owner) });
    }
    if (stage !== "complete" || !progress) return;
    const history = { queryKey: [...groupTradesKeyPrefix, groupId] };
    void queryClient.invalidateQueries(history);
    // the indexer trails the receipt; each session's refresh resolves once its poll window ends
    void Promise.allSettled(
      picks.map((pick) => {
        void queryClient.invalidateQueries({ queryKey: sessionChartKey(pick.detail.id) });
        return refreshSessionAfterTrade(queryClient, pick.detail.id);
      }),
    ).then(() => queryClient.invalidateQueries(history));
    // a recovered run's credits split is not known here, so its amount is left unsaid
    const splits = progress.recovered
      ? progress.recovered.creditsToSpend > 0n
        ? {}
        : undefined
      : pressedSplits.current;
    driver?.reset();
    onPlaced(placedOf(progress, picks, { symbol: collateral.symbol, decimals: collateral.decimals }, splits));
  }, [stage, progress, picks, driver, owner, groupId, queryClient, onPlaced, collateral.symbol, collateral.decimals]);

  const titleOf = (sessionId: string) =>
    picks.find((pick) => pick.detail.id === sessionId)?.detail.question ?? "A question";
  const syncing = indexerBehind;
  const over = funding !== null && amount !== undefined && amount > funding.available;
  const stored = owner !== undefined && readJournal(predictRunStore(), predictGroupFlowId(groupId, owner)) !== null;
  const action = mainAction({
    progress,
    ready: input !== null && !over && shares !== undefined,
    stored,
    indexerBehind: syncing,
  });
  const isRunning = stage === "quoting" || stage === "signing" || stage === "confirming";
  const isLocked = isRunning || Boolean(recovered) || stage === "moved" || (stage === "halted" && stored);

  const press = () => {
    if (!driver) return;
    if (action.kind === "start") {
      const sessions = rows.map((row, index) => ({
        sessionId: row.sessionId,
        slice: slices?.[index] ?? { share: 0n, cash: 0n, credits: 0n },
      }));
      const held = groupHeldTo(sessions, shown.current, slippage);
      pressedSplits.current = Object.fromEntries(
        sessions.map(({ sessionId, slice }) => [sessionId, sliceSplit(slice, held[sessionId]?.credits)]),
      );
      driver.start(held);
    }
    else if (action.kind === "confirm") driver.confirm();
    else if (action.kind === "resume") driver.resume();
    else if (action.kind === "retry") driver.retry();
  };

  const close = () => {
    if (closeDiscards(stage, stored)) driver?.reset();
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

  return (
    <GroupPredictDialog
      onClose={close}
      canClose={!isRunning || stage === "confirming"}
      sections={recovered ? (owner ? recoveredSections(picks, predictGroupFlowId(groupId, owner)) : []) : sections}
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
              splits: slices?.map((slice, index) =>
                slice.credits > 0n
                  ? { amount: sliceSplit(slice, creditsQuotes[index]?.quote), isEstimated: true }
                  : { amount: slice.share, isEstimated: false },
              ),
              onSharesChange: (next) => setEdited({ key: shareKey, shares: next }),
            }
          : undefined
      }
      details={
        shares && !recovered && !isRunning
          ? picks.map((pick) => {
              const index = rows.findIndex((row) => row.sessionId === pick.detail.id);
              const slice = slices?.[index];
              return slice && slice.share > 0n && pick.selected.length > 0 ? (
                <GroupTradeDetails
                  key={pick.detail.id}
                  pick={pick}
                  slice={slice}
                  credits={creditsQuotes[index] ?? { failed: false }}
                  tradeWallet={tradeWallet}
                  slippage={slippage}
                  collateral={collateral}
                  onShown={onShown}
                />
              ) : null;
            })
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
      status={groupStatusLine({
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
              : creditsFailed && action.kind === "start"
                ? CREDITS_UNAVAILABLE
                : undefined,
      })}
      action={{ ...action, onPress: press }}
      secondary={
        action.kind === "resume" || (stage === "halted" && stored)
          ? { text: "Discard", isDisabled: !progress?.mayDiscard, onPress: () => driver?.reset() }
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

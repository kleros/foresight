"use client";

import { useEffect, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";

import { GroupPredictDialog, type GroupEstimateSection } from "@/features/predict/components/GroupPredictDialog";
import type { PayTokenChoice } from "@/features/predict/components/PredictAmountSection";
import { GroupSharesError, splitShares, type GroupRequest } from "@/features/predict/flow/group";
import { useGroupPredictRun, type GroupPredictRunInput } from "@/features/predict/hooks/useGroupPredictRun";
import type { GroupPredictProgress } from "@/features/predict/run/groupDriver";
import { readJournal } from "@/features/predict/run/groupJournal";
import { predictGroupFlowId, predictRunStore } from "@/features/predict/run/interrupted";
import { useSlippageStore } from "@/features/predict/stores/slippageStore";
import { fundingRequest, shownAmount } from "@/features/predict/utils/funding";
import { fundsToAdd } from "@/features/predict/utils/predictSteps";
import { resolveSlippage } from "@/features/predict/utils/slippage";
import { sessionChartKey } from "@/features/sessions/api/getSessionChart";
import { refreshSessionAfterTrade } from "@/features/sessions/api/getSessionStats";
import { executorKey, useExecutor } from "@/features/trade-executor/api/getExecutor";
import { fundsKeyPrefix } from "@/features/trade-executor/api/getFunds";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import { creditsRoute, gnosisRouterAddress, sDaiDepositRoute, tradeExecutorFactoryAddress } from "@/config/contracts";

import { toSavedEstimates } from "@/app/market/[parentMarket]/_components/toPredictOptions";
import { usePredictFunding } from "@/app/market/[parentMarket]/_components/usePredictFunding";

import { shareRows, toGroupMembers, type GroupPick } from "./groupPredict";
import { closeDiscards, groupSetupSteps, groupStatusLine, groupSteps, mainAction } from "./groupPredictCopy";
import { GroupTradeDetails } from "./GroupTradeDetails";
import type { MemberRead } from "./MemberEvents";

export interface GroupPlaced {
  /** Sessions whose share was placed, in whole or in part. */
  sessions: number;
  /** Sessions whose share stayed in the trade wallet. */
  idle: number;
}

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

  const router = gnosisRouterAddress(DEFAULT_CHAIN_ID);
  const factory = tradeExecutorFactoryAddress(DEFAULT_CHAIN_ID);
  const members = () => {
    // the group driver stops on a throw here before anything more is signed
    if (!owner || !tradeWallet || !factory || !router) throw new Error("No wallet is connected on Gnosis.");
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
  // read when Predict is pressed and before each sub-run, not when the run is built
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
      // a stopped run may have created the wallet or added funds, which the balances must show
      void queryClient.invalidateQueries({ queryKey: fundsKeyPrefix });
      void queryClient.invalidateQueries({ queryKey: executorKey(owner) });
    }
    if (stage !== "complete" || !progress) return;
    for (const pick of picks) {
      void queryClient.invalidateQueries({ queryKey: sessionChartKey(pick.detail.id) });
      void refreshSessionAfterTrade(queryClient, pick.detail.id);
    }
    driver?.reset();
    onPlaced(placedOf(progress));
  }, [stage, progress, picks, driver, owner, queryClient, onPlaced]);

  const titleOf = (sessionId: string) =>
    picks.find((pick) => pick.detail.id === sessionId)?.detail.question ?? "A question";
  const syncing = indexerBehind;
  const over = funding !== null && amount !== undefined && amount > funding.available;
  // read each render: the driver writes the record before any sub-run signs and clears it once nothing is left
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
    if (action.kind === "start") driver.start();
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
              onSharesChange: (next) => setEdited({ key: shareKey, shares: next }),
            }
          : undefined
      }
      details={
        shares && !recovered && !isRunning
          ? picks.map((pick) => {
              const index = rows.findIndex((row) => row.sessionId === pick.detail.id);
              const share = index >= 0 ? (shares[index] ?? 0n) : 0n;
              return share > 0n && pick.selected.length > 0 ? (
                <GroupTradeDetails
                  key={pick.detail.id}
                  pick={pick}
                  share={share}
                  tradeWallet={tradeWallet}
                  slippageBps={slippage.tradeBps}
                  collateral={collateral}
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
              ? "Waiting for the market data to catch up with the chain."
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

const placedOf = (progress: GroupPredictProgress): GroupPlaced => ({
  sessions: progress.subRuns.filter((sub) => sub.state === "settled" || sub.state === "partial").length,
  idle: progress.subRuns.filter((sub) => sub.state === "idle").length,
});

/** The funds row's words: the credits and the collateral the trade wallet takes in. */
const addingText = (add: ReturnType<typeof fundsToAdd>): string =>
  [
    ...(add.credits ? [`${shownAmount(add.credits, 18)} credits`] : []),
    ...(add.toAdd > 0n ? [`${shownAmount(add.toAdd, add.decimals)} ${add.symbol}`] : []),
  ].join(" + ");

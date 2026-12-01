"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@kleros/ui-components-library";
import clsx from "clsx";
import type { Address } from "viem";
import { useAccount } from "wagmi";

import { readJournal } from "@/features/predict/run/groupJournal";
import { predictGroupFlowId, predictRunStore } from "@/features/predict/run/interrupted";
import { tabOwnership } from "@/features/predict/run/ownership";
import { useEstimateStore } from "@/features/predict/stores/estimateStore";
import { RUNNING_ELSEWHERE } from "@/features/predict/utils/predictSteps";
import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import { optionNoun, optionNounSingular } from "@/features/sessions/utils/optionNoun";

import { SectionCard } from "@/components/ui/SectionCard";
import EnsureChain from "@/components/wallet/EnsureChain";

import { INERT } from "@/utils/inert";

import { usePredictDock } from "@/app/market/[parentMarket]/_components/usePredictDock";

import { groupBlocker, groupPicks, type GroupBlocker, type GroupPlaced } from "./groupPredict";
import type { MemberRead } from "./MemberEvents";

// the run pulls in the orchestrator, the quoter and a chain client, which the page needs only once Predict is pressed
const PredictSuccessDialog = dynamic(
  () =>
    import("@/app/market/[parentMarket]/_components/PredictSuccessDialog").then(
      (module) => module.PredictSuccessDialog,
    ),
  { ssr: false },
);

const GroupPredictRunner = dynamic(() => import("./GroupPredictRunner").then((module) => module.GroupPredictRunner), {
  ssr: false,
});

const CTA = "predict-cta predict-card-cta";

/** How often a stored run held by another tab is asked about again, since letting go of it writes nothing. */
const HELD_ELSEWHERE_POLL_MS = 2_000;

const blockerText = (blocker: GroupBlocker, noun: string): string | null =>
  ({
    loading: null,
    failed: "Could not load every question of this group. Try again in a moment.",
    closed: "Trading has closed.",
    unsupported: "These questions use different collateral.",
    unfinished: null,
    "no-liquidity": `None of the ${noun} can be traded yet.`,
    "no-move": "Set an estimate above or below the market to predict.",
    disconnected: "Connect a wallet to predict.",
    syncing: "Waiting for the market data to catch up with the chain.",
  })[blocker];

/** The group's one Predict: every member's estimates, one amount, one run across the members. */
export function GroupPredictCard({
  groupId,
  reads,
  readsById,
}: {
  groupId: string;
  /** In group order; undefined while a member is unread. */
  reads: readonly (MemberRead | undefined)[];
  readsById: Readonly<Record<string, MemberRead | undefined>>;
}) {
  const { address } = useAccount();
  const estimates = useEstimateStore((state) => state.estimates);
  const indexerBehind = useIndexerBehind();
  const [isOpen, setIsOpen] = useState(false);
  const [placed, setPlaced] = useState<GroupPlaced>();
  const [isSuccessOpen, setIsSuccessOpen] = useState(false);
  // whether this wallet has a stored grouped run, and whether another tab drives it; unread until the effect runs
  const [stored, setStored] = useState<{ owner: Address; run: boolean; heldElsewhere: boolean | undefined }>();
  const [refresh, setReads] = useState(0);
  const asked = useRef(0);
  const known = stored && stored.owner === address ? stored : undefined;

  useEffect(() => {
    if (isOpen || !address) return;
    const flowId = predictGroupFlowId(groupId, address);
    const run = readJournal(predictRunStore(), flowId) !== null;
    const ask = ++asked.current;
    setStored({ owner: address, run, heldElsewhere: run ? undefined : false });
    if (!run) return;
    void tabOwnership()
      .heldElsewhere(flowId)
      .then((held) => {
        if (asked.current === ask) setStored({ owner: address, run, heldElsewhere: held });
      });
  }, [address, groupId, isOpen, refresh]);

  // another tab's run lives in the same storage; a null key is a clear of all of it
  useEffect(() => {
    if (!address) return;
    const flowId = predictGroupFlowId(groupId, address);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.includes(flowId)) setReads((count) => count + 1);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [address, groupId]);

  const heldElsewhere = known?.heldElsewhere;
  useEffect(() => {
    if (!known?.run || heldElsewhere === false) return;
    const timer = setInterval(() => setReads((count) => count + 1), HELD_ELSEWHERE_POLL_MS);
    return () => clearInterval(timer);
  }, [known?.run, heldElsewhere]);

  const onPlaced = useCallback((result: GroupPlaced) => {
    setPlaced(result);
    setIsOpen(false);
    setIsSuccessOpen(result.sessions > 0);
  }, []);

  const picks = groupPicks(reads, estimates);
  // an open run keeps the members it was opened with through a read that briefly loses one
  const lastPicks = useRef(picks);
  if (picks) lastPicks.current = picks;
  const runPicks = picks ?? lastPicks.current;
  const hasStoredRun = Boolean(known?.run);
  const blocker = groupBlocker({
    reads,
    picks,
    connected: Boolean(address),
    hasStoredRun,
    indexerBehind: indexerBehind !== false,
  });
  const noun = optionNoun(picks?.[0]?.detail.itemNamePlural ?? null);
  const count = picks?.reduce((sum, pick) => sum + pick.selected.length, 0) ?? 0;
  const text = blocker ? blockerText(blocker, noun) : null;
  const isDisabled = blocker !== null || (address !== undefined && known === undefined);

  const label = count > 0 ? `Predict ${count} ${count === 1 ? "estimate" : "estimates"}` : "Predict estimates";
  // pinned to the viewport's foot while Predict is live and the card's own place, under every row, is out of view
  const dock = usePredictDock(!isDisabled && !hasStoredRun, label);
  const predict = () => {
    const button = (
      <Button
        className={CTA}
        text={label}
        isDisabled={isDisabled && dock.phase !== "leaving"}
        onPress={() => setIsOpen(true)}
      />
    );
    return address ? <EnsureChain className={CTA}>{button}</EnsureChain> : button;
  };

  return (
    <div
      ref={dock.ref}
      data-predict-dock={dock.isDocked ? "" : undefined}
      data-stuck={dock.isStuck ? "" : undefined}
      data-entering={dock.phase === "entering" ? "" : undefined}
      data-leaving={dock.phase === "leaving" ? "" : undefined}
      {...(dock.phase === "leaving" ? INERT : {})}
      onAnimationEnd={dock.onAnimationEnd}
      style={dock.style}
      className={clsx(dock.isDocked && "predict-dock group-predict-dock")}
    >
      <SectionCard
        className={clsx(
          "flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4 md:px-8",
          dock.isDocked && "predict-dock-panel",
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {/* pinned on a phone, the heading folds away and leaves Predict */}
          <div className={dock.isDocked ? "predict-dock-fold" : "contents"}>
            <div className={dock.isDocked ? "min-h-0 overflow-hidden md:contents" : "contents"}>
              <h3 className="text-fs-text-primary text-base font-semibold">Place your estimates</h3>
            </div>
          </div>
        </div>
        <div className="shrink-0">
          {hasStoredRun ? (
            <Button
              className={CTA}
              text="Resume"
              isDisabled={heldElsewhere !== false}
              onPress={() => setIsOpen(true)}
            />
          ) : (
            predict()
          )}
        </div>
        {hasStoredRun ? (
          <p className="text-fs-text-secondary w-full text-sm">
            A grouped prediction did not finish.
            {heldElsewhere ? ` ${RUNNING_ELSEWHERE}` : null}
          </p>
        ) : text ? (
          <p className="text-fs-text-secondary w-full text-sm">{text}</p>
        ) : placed ? (
          <p role="status" className="text-fs-text-secondary w-full text-sm">
            {`Placed in ${placed.sessions} ${placed.sessions === 1 ? "question" : "questions"}.`}
            {placed.idle > 0 ? ` Nothing to trade in ${placed.idle}; its share is in your trade wallet.` : ""}
          </p>
        ) : null}
        {isOpen && runPicks ? (
          <GroupPredictRunner
            groupId={groupId}
            picks={runPicks}
            reads={readsById}
            indexerBehind={indexerBehind !== false}
            onClose={() => setIsOpen(false)}
            onPlaced={onPlaced}
          />
        ) : null}
        {isSuccessOpen && placed ? (
          <PredictSuccessDialog
            isOpen
            placed={{
              estimates: placed.estimates,
              amount: placed.amount,
              symbol: placed.collateral.symbol,
              decimals: placed.collateral.decimals,
            }}
            leftOut={[]}
            optionNoun={optionNounSingular(reads.find((read) => read?.detail)?.detail?.itemName ?? null)}
            onClose={() => setIsSuccessOpen(false)}
          />
        ) : null}
      </SectionCard>
    </div>
  );
}

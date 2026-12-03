"use client";

import dynamic from "next/dynamic";
import { useCallback, useContext, useEffect, useRef, useState } from "react";

import { Button } from "@kleros/ui-components-library";
import { QueryClientContext } from "@tanstack/react-query";
import clsx from "clsx";
import type { Address } from "viem";
import { useAccount } from "wagmi";

import { readJournal } from "@/features/predict/run/groupJournal";
import { predictGroupFlowId, predictRunStore } from "@/features/predict/run/interrupted";
import { tabOwnership } from "@/features/predict/run/ownership";
import { useEstimateStore } from "@/features/predict/stores/estimateStore";
import { RUNNING_ELSEWHERE } from "@/features/predict/utils/predictSteps";
import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import { useIndexerLagUnread } from "@/features/sessions/api/indexerLagQuery";
import { optionNoun, optionNounSingular } from "@/features/sessions/utils/optionNoun";

import { SectionCard } from "@/components/ui/SectionCard";
import EnsureChain from "@/components/wallet/EnsureChain";

import { INERT } from "@/utils/inert";

import { usePredictDock } from "@/app/market/[parentMarket]/_components/usePredictDock";

import { groupBlocker, groupPicks, type GroupBlocker, type GroupPlaced } from "./groupPredict";
import { LAG_UNREAD, placedNote, SYNCING } from "./groupPredictCopy";
import type { HeldRun } from "./GroupPredictRunner";
import type { MemberRead } from "./MemberEvents";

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

const blockerText = (blocker: GroupBlocker, noun: string, lagUnread: boolean): string | null =>
  ({
    loading: null,
    failed: "Could not load every question of this group. Try again in a moment.",
    closed: "Trading has closed.",
    unsupported: "These questions use different collateral.",
    unfinished: null,
    "no-liquidity": `None of the ${noun} can be traded yet.`,
    "no-move": "Set an estimate above or below the market to predict.",
    disconnected: "Connect a wallet to predict.",
    syncing: lagUnread ? LAG_UNREAD : SYNCING,
  })[blocker];

/** Reports whether the last indexer-lag read failed; mounted only under a query client. */
function LagUnreadWatch({ onUnread }: { onUnread: (unread: boolean) => void }) {
  const unread = useIndexerLagUnread();
  useEffect(() => onUnread(unread), [unread, onUnread]);
  return null;
}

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
  const hasQueryClient = useContext(QueryClientContext) !== undefined;
  const [lagUnread, setLagUnread] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [placed, setPlaced] = useState<GroupPlaced>();
  const [isSuccessOpen, setIsSuccessOpen] = useState(false);
  const [stored, setStored] = useState<{ owner: Address; run: boolean; heldElsewhere: boolean | undefined }>();
  const [refresh, setReads] = useState(0);
  const asked = useRef(0);
  const heldRun = useRef<HeldRun>(undefined);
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

  // a storage event's key is null when another tab clears localStorage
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
    setIsSuccessOpen(result.estimates > 0);
  }, []);

  const picks = groupPicks(reads, estimates);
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
  const text = blocker ? blockerText(blocker, noun, lagUnread) : null;
  const isDisabled = blocker !== null || (address !== undefined && known === undefined);

  const label = count > 0 ? `Predict ${count} ${count === 1 ? "estimate" : "estimates"}` : "Predict estimates";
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
        ) : (
          <>
            {text ? <p className="text-fs-text-secondary w-full text-sm">{text}</p> : null}
            {placed ? (
              <p role="status" className="text-fs-text-secondary w-full text-sm">
                {placedNote(placed)}
              </p>
            ) : null}
          </>
        )}
        {hasQueryClient ? <LagUnreadWatch onUnread={setLagUnread} /> : null}
        {isOpen && runPicks ? (
          <GroupPredictRunner
            groupId={groupId}
            picks={runPicks}
            reads={readsById}
            indexerBehind={indexerBehind !== false}
            heldRun={heldRun}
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
            leftOut={placed.leftOut ?? []}
            optionNoun={optionNounSingular(reads.find((read) => read?.detail)?.detail?.itemName ?? null)}
            onClose={() => setIsSuccessOpen(false)}
          />
        ) : null}
      </SectionCard>
    </div>
  );
}

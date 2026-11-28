"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { createMemoryStorage, fromWebStorage } from "@foresight/tx-orchestrator";
import { useAtlasProvider } from "@kleros/kleros-app";
import { useAccount } from "wagmi";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { publicClient } from "@/lib/web3/public-client";

import { atlasUploader, deployCtx, walletGateway } from "./useSessionDeploy";
import { createGroupDeploy, type GroupDeployDriver, type GroupDeployProgress } from "../deploy/groupDeploy";
import { LostImagesError, memberSources } from "../deploy/memberSources";
import { createIndexerSessionLookup } from "../deploy/sessionLookup";
import { useDraftStore } from "../stores/draftStore";
import { decisionQuestionIssue } from "../utils/assessDraft";
import { splitDraft } from "../utils/splitDraft";

export function useGroupDeploy(): {
  driver: GroupDeployDriver;
  progress: GroupDeployProgress;
  /** Splits the draft as it stands with these questions, unless a stored group is resumed instead. */
  start: (questions: string[]) => void;
} {
  const { address, chainId } = useAccount();

  const atlas = useAtlasProvider();
  const atlasRef = useRef(atlas);
  atlasRef.current = atlas;

  const questionsRef = useRef<string[]>([]);
  /** Members, by group key and index, whose lost images the creator has been told about. */
  const lossShown = useRef(new Set<string>());

  const driver = useMemo(
    () =>
      createGroupDeploy({
        gateway: walletGateway(),
        uploader: atlasUploader(atlasRef),
        ctx: () => deployCtx(address, chainId),
        storage: typeof window === "undefined" ? createMemoryStorage() : fromWebStorage(window.localStorage),
        flowId: "session-create-group",
        partition: () => {
          const parts = splitDraft(useDraftStore.getState().draft, { questions: questionsRef.current });
          const issue = parts.map((part) => decisionQuestionIssue(part.draft.name)).find(Boolean);
          if (issue) throw new Error(issue);
          return parts;
        },
        sources: (part, images) => {
          const member = `${part.group.key}/${part.group.index}`;
          try {
            const live = useDraftStore.getState().draft;
            return memberSources({ part, images, live, lossAccepted: lossShown.current.has(member) });
          } catch (error) {
            if (error instanceof LostImagesError) lossShown.current.add(member);
            throw error;
          }
        },
        // Uncached: viem holds a block number for `cacheTime`.
        findSession: createIndexerSessionLookup(fetchGraphql, () => publicClient.getBlockNumber({ cacheTime: 0 })),
        chainTime: async () => Number((await publicClient.getBlock({ blockTag: "latest" })).timestamp),
      }),
    [address, chainId],
  );

  useEffect(() => () => driver.dispose(), [driver]);

  const progress = useSyncExternalStore(
    (cb) => driver.subscribe(cb),
    () => driver.getProgress(),
    () => driver.getProgress(),
  );

  const start = (questions: string[]) => {
    questionsRef.current = questions;
    driver.start();
  };

  return { driver, progress, start };
}

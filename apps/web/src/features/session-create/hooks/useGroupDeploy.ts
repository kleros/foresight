"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { createMemoryStorage, createViemTxGateway, fromWebStorage } from "@foresight/tx-orchestrator";
import { useAtlasProvider } from "@kleros/kleros-app";
import { getAccount, sendTransaction } from "@wagmi/core";

import { createMetadataUploader } from "@/lib/atlas/ipfs";
import { DOCUMENT_UPLOAD_ROLE, IMAGE_UPLOAD_ROLE } from "@/lib/atlas/uploads";
import { fetchGraphql } from "@/lib/graphql/batcher";
import { publicClient } from "@/lib/web3/public-client";
import { wagmiConfig } from "@/lib/web3/wagmi";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import { sessionFactoryAddress } from "@/config/contracts";
import { IPFS_GATEWAY } from "@/config/ipfs";

import {
  createGroupDeploy,
  type GroupDeployDriver,
  type GroupDeployProgress,
  type GroupOwnership,
} from "../deploy/groupDeploy";
import { partSources } from "../deploy/partSources";
import { createIndexerSessionLookup } from "../deploy/sessionLookup";
import type { SessionDeployCtx } from "../flow/types";
import { useDraftStore } from "../stores/draftStore";
import { takenQuestions, useSplitStore } from "../stores/splitStore";
import { splitDraft, type SplitPart } from "../utils/splitDraft";

export const GROUP_FLOW_ID = "session-create-group";

/** The server has no storage, so the first client render must not read it either. */
const SERVER_PROGRESS: GroupDeployProgress = { stage: "idle", members: [] };

/** The live draft, split by the questions confirmed for it as it stands now. */
export function groupPartition(): SplitPart[] {
  const { draft } = useDraftStore.getState();
  const questions = takenQuestions(useSplitStore.getState().taken, draft);
  if (!questions) throw new Error("Confirm the split again: it was withdrawn, or the outcomes changed since.");
  return splitDraft(draft, { questions });
}

/** Read at call time: wagmi signs with whichever account is connected then. */
function liveCtx(): SessionDeployCtx {
  const live = getAccount(wagmiConfig);
  const chainId = live.chainId ?? DEFAULT_CHAIN_ID;
  const factory = sessionFactoryAddress(chainId);
  if (!live.address) throw new Error("Connect the wallet you want to deploy from.");
  if (!factory) throw new Error("There is no session factory on this network.");
  return { chainId, factory, deployer: live.address };
}

/** @param ownership read once, on mount. */
export function useGroupDeploy(ownership?: GroupOwnership): {
  driver: GroupDeployDriver;
  progress: GroupDeployProgress;
} {
  const atlas = useAtlasProvider();
  const atlasRef = useRef(atlas);
  atlasRef.current = atlas;

  const [driver] = useState(() =>
    createGroupDeploy({
      gateway: createViemTxGateway({
        client: publicClient,
        sendTransaction: (tx) => sendTransaction(wagmiConfig, { to: tx.to, data: tx.data, value: tx.value }),
      }),
      uploader: createMetadataUploader({
        uploadImage: (file) => atlasRef.current.uploadFile(file, IMAGE_UPLOAD_ROLE),
        uploadDocument: (file) => atlasRef.current.uploadFile(file, DOCUMENT_UPLOAD_ROLE),
        gateway: IPFS_GATEWAY,
      }),
      ctx: liveCtx,
      storage: typeof window === "undefined" ? createMemoryStorage() : fromWebStorage(window.localStorage),
      flowId: GROUP_FLOW_ID,
      partition: groupPartition,
      sources: partSources,
      // Uncached: viem holds a block number for `cacheTime`.
      findSession: createIndexerSessionLookup(fetchGraphql, () => publicClient.getBlockNumber({ cacheTime: 0 })),
      chainTime: async () => Number((await publicClient.getBlock({ blockTag: "latest" })).timestamp),
      ownership,
    }),
  );

  useEffect(() => {
    const onHide = () => driver.dispose();
    const onStorage = () => driver.sync();
    window.addEventListener("pagehide", onHide);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("storage", onStorage);
      driver.dispose();
    };
  }, [driver]);

  const progress = useSyncExternalStore(
    (cb) => driver.subscribe(cb),
    () => driver.getProgress(),
    () => SERVER_PROGRESS,
  );

  return { driver, progress };
}

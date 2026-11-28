"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { createViemTxGateway, type FlowRunStore, type TxGateway } from "@foresight/tx-orchestrator";
import { useAtlasProvider } from "@kleros/kleros-app";
import { sendTransaction } from "@wagmi/core";
import type { Address } from "viem";
import { useAccount } from "wagmi";

import { createMetadataUploader } from "@/lib/atlas/ipfs";
import type { MetadataUploader } from "@/lib/atlas/types";
import { DOCUMENT_UPLOAD_ROLE, IMAGE_UPLOAD_ROLE } from "@/lib/atlas/uploads";
import { createRunStore } from "@/lib/flowRunStore";
import { fetchGraphql } from "@/lib/graphql/batcher";
import { publicClient } from "@/lib/web3/public-client";
import { wagmiConfig } from "@/lib/web3/wagmi";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import { sessionFactoryAddress } from "@/config/contracts";
import { IPFS_GATEWAY } from "@/config/ipfs";

import { createIndexedProbe } from "../deploy/indexedProbe";
import { createOrchestratedDeploy, type DeploySources } from "../deploy/orchestratedDriver";
import { createIndexerSessionLookup } from "../deploy/sessionLookup";
import { toDeployInput, toMetadataInput } from "../deploy/toDeployInput";
import type { SessionDeployDriver, SessionDeployProgress } from "../deploy/types";
import type { SessionDeployCtx } from "../flow/types";
import { useDraftStore } from "../stores/draftStore";
import { getImageFile, imageSlot } from "../stores/imageStore";
import type { SessionDraft } from "../types/draft";

export const walletGateway = (): TxGateway =>
  createViemTxGateway({
    client: publicClient,
    sendTransaction: (tx) => sendTransaction(wagmiConfig, { to: tx.to, data: tx.data, value: tx.value }),
  });

export const atlasUploader = (atlas: { current: ReturnType<typeof useAtlasProvider> }): MetadataUploader =>
  createMetadataUploader({
    uploadImage: (file) => atlas.current.uploadFile(file, IMAGE_UPLOAD_ROLE),
    uploadDocument: (file) => atlas.current.uploadFile(file, DOCUMENT_UPLOAD_ROLE),
    gateway: IPFS_GATEWAY,
  });

export function deployCtx(address: Address | undefined, chainId: number | undefined): SessionDeployCtx {
  const factory = sessionFactoryAddress(chainId ?? DEFAULT_CHAIN_ID);
  if (!address) throw new Error("Connect the wallet you want to deploy from.");
  if (!factory) throw new Error("There is no session factory on this network.");
  return { chainId: chainId ?? DEFAULT_CHAIN_ID, factory, deployer: address };
}

/** The deploy input for `draft`, with the image files picked for it. */
export function draftSources(draft: SessionDraft): DeploySources {
  const hero = getImageFile("hero");
  if (!hero) throw new Error("Pick a hero image before deploying.");
  const gallery = draft.outcomes.flatMap((outcome, outcomeIndex) =>
    outcome.images.map((image) => {
      const source = getImageFile(imageSlot(image.id));
      if (!source) {
        throw new Error(`The image "${image.fileName}" did not survive the last reload. Re-add or remove it.`);
      }
      return { outcomeIndex, label: image.title, source };
    }),
  );
  return {
    deploy: toDeployInput(draft),
    metadata: toMetadataInput(draft),
    images: { hero, icon: getImageFile("icon"), gallery },
  };
}

export function useSessionDeploy(outcomeCount: number): {
  driver: SessionDeployDriver;
  progress: SessionDeployProgress;
} {
  const { address, chainId } = useAccount();

  const atlas = useAtlasProvider();
  const atlasRef = useRef(atlas);
  atlasRef.current = atlas;

  const storeRef = useRef<FlowRunStore | undefined>(undefined);
  storeRef.current ??= createRunStore();

  const driver = useMemo<SessionDeployDriver>(
    () =>
      createOrchestratedDeploy({
        gateway: walletGateway(),
        uploader: atlasUploader(atlasRef),
        outcomeCount,
        store: storeRef.current,
        // Uncached: viem holds a block number for `cacheTime`.
        findSession: createIndexerSessionLookup(fetchGraphql, () => publicClient.getBlockNumber({ cacheTime: 0 })),
        awaitIndexed: createIndexedProbe(fetchGraphql),
        chainTime: async () => Number((await publicClient.getBlock({ blockTag: "latest" })).timestamp),
        flowId: "session-create-draft",
        ctx: () => deployCtx(address, chainId),
        sources: () => draftSources(useDraftStore.getState().draft),
      }),
    [address, chainId, outcomeCount],
  );

  // A wallet or chain change builds a new driver. The old one is let go of
  // rather than left running: its run is in storage, and this one recovers it.
  useEffect(() => {
    driver.recover();
    return () => driver.dispose();
  }, [driver]);

  const progress = useSyncExternalStore(
    (cb) => driver.subscribe(cb),
    () => driver.getProgress(),
    () => driver.getProgress(),
  );

  return { driver, progress };
}

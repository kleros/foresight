"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { createMemoryStorage, createViemTxGateway, fromWebStorage } from "@foresight/tx-orchestrator";
import { useAtlasProvider } from "@kleros/kleros-app";
import { sendTransaction } from "@wagmi/core";
import { useAccount } from "wagmi";

import { createMetadataUploader } from "@/lib/atlas/ipfs";
import { DOCUMENT_UPLOAD_ROLE, IMAGE_UPLOAD_ROLE } from "@/lib/atlas/uploads";
import { fetchGraphql } from "@/lib/graphql/batcher";
import { publicClient } from "@/lib/web3/public-client";
import { wagmiConfig } from "@/lib/web3/wagmi";

import { DEFAULT_CHAIN_ID } from "@/config/chains";
import { sessionFactoryAddress } from "@/config/contracts";
import { IPFS_GATEWAY } from "@/config/ipfs";

import { createGroupDeploy, type GroupDeployDriver, type GroupDeployProgress } from "../deploy/groupDeploy";
import type { DeploySources } from "../deploy/orchestratedDriver";
import { createIndexerSessionLookup } from "../deploy/sessionLookup";
import { toDeployInput, toMetadataInput } from "../deploy/toDeployInput";
import { useDraftStore } from "../stores/draftStore";
import { getImageFile, imageSlot } from "../stores/imageStore";
import { splitDraft, splitLayout, type SplitPart } from "../utils/splitDraft";

/** One member's deploy input, read from the image store while the partition is being frozen. */
function partSources(part: SplitPart): DeploySources {
  const hero = getImageFile("hero");
  if (!hero) throw new Error("Pick a hero image before deploying.");
  const gallery = part.draft.outcomes.flatMap((outcome, outcomeIndex) =>
    outcome.images.map((image) => {
      const source = getImageFile(imageSlot(image.id));
      if (!source)
        throw new Error(`The image "${image.fileName}" did not survive the last reload. Re-add or remove it.`);
      return { outcomeIndex, label: image.title, source };
    }),
  );
  return {
    deploy: toDeployInput(part.draft),
    metadata: toMetadataInput(part.draft),
    images: { hero, icon: getImageFile("icon"), gallery },
  };
}

export function useGroupDeploy(): {
  driver: GroupDeployDriver;
  progress: GroupDeployProgress;
  /** Freezes the live draft into one session per question and deploys them. */
  startSplit: (questions: string[]) => void;
} {
  const { address, chainId } = useAccount();
  const factory = sessionFactoryAddress(chainId ?? DEFAULT_CHAIN_ID);

  const atlas = useAtlasProvider();
  const atlasRef = useRef(atlas);
  atlasRef.current = atlas;

  /** The confirmed questions and the outcome layout they were written for. */
  const split = useRef<{ questions: string[]; layout: string | null } | null>(null);
  /** Bumped when the page comes back from the back-forward cache, whose driver was let go of. */
  const [generation, setGeneration] = useState(0);

  const driver = useMemo<GroupDeployDriver>(
    () =>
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
        ctx: () => {
          if (!address) throw new Error("Connect the wallet you want to deploy from.");
          if (!factory) throw new Error("There is no session factory on this network.");
          return { chainId: chainId ?? DEFAULT_CHAIN_ID, factory, deployer: address };
        },
        storage: typeof window === "undefined" ? createMemoryStorage() : fromWebStorage(window.localStorage),
        flowId: "session-create-group",
        partition: () => {
          const { draft } = useDraftStore.getState();
          const taken = split.current;
          if (!taken || taken.layout !== splitLayout(draft)) {
            throw new Error("The outcomes changed since the split was confirmed. Confirm it again.");
          }
          return splitDraft(draft, { questions: taken.questions });
        },
        sources: partSources,
        // Uncached: viem holds a block number for `cacheTime`.
        findSession: createIndexerSessionLookup(fetchGraphql, () => publicClient.getBlockNumber({ cacheTime: 0 })),
        chainTime: async () => Number((await publicClient.getBlock({ blockTag: "latest" })).timestamp),
      }),
    // `generation` rebuilds a driver let go of on `pagehide`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [address, chainId, factory, generation],
  );

  useEffect(() => {
    // A closed tab lets go of the group's claim at once, unless a wallet prompt is still open.
    const onHide = () => driver.dispose();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setGeneration((g) => g + 1);
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      driver.dispose();
    };
  }, [driver]);

  const progress = useSyncExternalStore(
    (cb) => driver.subscribe(cb),
    () => driver.getProgress(),
    () => driver.getProgress(),
  );

  return {
    driver,
    progress,
    startSplit: (questions) => {
      split.current = { questions, layout: splitLayout(useDraftStore.getState().draft) };
      driver.start();
    },
  };
}

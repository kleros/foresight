"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { createMemoryStorage, createViemTxGateway, fromWebStorage } from "@foresight/tx-orchestrator";
import { useAtlasProvider } from "@kleros/kleros-app";
import { getAccount, sendTransaction } from "@wagmi/core";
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
import { partSources } from "../deploy/partSources";
import { createIndexerSessionLookup } from "../deploy/sessionLookup";
import { useDraftStore } from "../stores/draftStore";
import { splitDraft, splitLayout } from "../utils/splitDraft";

/** The server has no storage, so the first client render must not read it either. */
const SERVER_PROGRESS: GroupDeployProgress = { stage: "idle", members: [] };

export function useGroupDeploy(): {
  driver: GroupDeployDriver;
  progress: GroupDeployProgress;
  /** Freezes the live draft into one session per question and deploys them. */
  startSplit: (questions: string[]) => void;
} {
  const { address, chainId } = useAccount();

  const atlas = useAtlasProvider();
  const atlasRef = useRef(atlas);
  atlasRef.current = atlas;

  /** The confirmed questions and the outcome layout they were written for. */
  const split = useRef<{ questions: string[]; layout: string | null } | null>(null);
  /** Bumped when the page comes back from the back-forward cache, whose driver was let go of. */
  const [generation, setGeneration] = useState(0);

  const createDriver = () =>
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
      // Read at call time: wagmi signs with whichever account is connected then.
      ctx: () => {
        const live = getAccount(wagmiConfig);
        const liveChain = live.chainId ?? DEFAULT_CHAIN_ID;
        const liveFactory = sessionFactoryAddress(liveChain);
        if (!live.address) throw new Error("Connect the wallet you want to deploy from.");
        if (!liveFactory) throw new Error("There is no session factory on this network.");
        return { chainId: liveChain, factory: liveFactory, deployer: live.address };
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
    });

  const [active, setActive] = useState(() => ({ address, chainId, generation, driver: createDriver() }));
  if (active.address !== address || active.chainId !== chainId || active.generation !== generation) {
    setActive({ address, chainId, generation, driver: createDriver() });
  }
  const { driver } = active;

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
    () => SERVER_PROGRESS,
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

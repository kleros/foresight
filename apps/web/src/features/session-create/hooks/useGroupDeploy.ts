"use client";

import { useEffect, useReducer, useRef, useSyncExternalStore } from "react";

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

import { draftSources } from "../deploy/draftSources";
import { createGroupDeploy, type GroupDeployDriver, type GroupDeployProgress } from "../deploy/groupDeploy";
import { createIndexerSessionLookup } from "../deploy/sessionLookup";
import { useDraftStore } from "../stores/draftStore";
import { splitDraft } from "../utils/splitDraft";

export type GroupDeploy = {
  driver: GroupDeployDriver;
  progress: GroupDeployProgress;
  /** Freezes the draft split under these questions and starts deploying it. */
  begin: (questions: string[]) => void;
};

/** Uncached: viem holds a block number for `cacheTime`. */
const chainHead = () => publicClient.getBlockNumber({ cacheTime: 0 });

export function useGroupDeploy(): GroupDeploy {
  const { address, chainId } = useAccount();
  const atlas = useAtlasProvider();

  // Read through refs: one driver lives for the page, and a wallet switch is
  // something it checks for, not a reason to replace it.
  const wallet = useRef({ address, chainId });
  wallet.current = { address, chainId };
  const atlasRef = useRef(atlas);
  atlasRef.current = atlas;
  const questions = useRef<string[]>([]);

  const make = (): GroupDeployDriver =>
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
      storage: typeof window === "undefined" ? createMemoryStorage() : fromWebStorage(window.localStorage),
      flowId: "session-create-group",
      ctx: () => {
        const { address: deployer, chainId: chain } = wallet.current;
        const factory = sessionFactoryAddress(chain ?? DEFAULT_CHAIN_ID);
        if (!deployer) throw new Error("Connect the wallet you want to deploy from.");
        if (!factory) throw new Error("There is no session factory on this network.");
        return { chainId: chain ?? DEFAULT_CHAIN_ID, factory, deployer };
      },
      partition: () => splitDraft(useDraftStore.getState().draft, { questions: questions.current }),
      sources: (part) => draftSources(part.draft),
      findSession: createIndexerSessionLookup(fetchGraphql, chainHead),
      chainHead,
      chainTime: async () => Number((await publicClient.getBlock({ blockTag: "latest" })).timestamp),
    });

  const owned = useRef<{ driver: GroupDeployDriver; disposed: boolean } | null>(null);
  owned.current ??= { driver: make(), disposed: false };
  const [, rebuilt] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    // A development remount runs the cleanup below first, so the driver it let go of is replaced.
    if (owned.current?.disposed) {
      owned.current = { driver: make(), disposed: false };
      rebuilt();
    }
    const mine = owned.current!;
    return () => {
      mine.disposed = true;
      mine.driver.dispose();
    };
  }, []);

  const driver = owned.current.driver;
  const progress = useSyncExternalStore(
    (cb) => driver.subscribe(cb),
    () => driver.getProgress(),
    () => driver.getProgress(),
  );

  return {
    driver,
    progress,
    begin: (confirmed) => {
      questions.current = confirmed;
      driver.start();
    },
  };
}

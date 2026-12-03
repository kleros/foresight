import type { TxGateway } from "@foresight/tx-orchestrator";
import { decodeFunctionData, encodeFunctionData, type TransactionReceipt } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sessionFactoryAbi } from "@/config/contracts";

import { minedReceipt } from "../../flow/__tests__/support/chainLogs";
import type { GroupDeployDriver } from "../groupDeploy";
import { freshWorld, groupParts, groupTab, hashOf, placesOf } from "./support/groupChain";

const drivers: GroupDeployDriver[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

const settled = (driver: GroupDeployDriver) =>
  vi.waitFor(() => expect(["halted", "complete"]).toContain(driver.getProgress().stage));

describe("An older prompt after a later Continue transaction settles", () => {
  it.each(
    (["reverted", "cancelled", "replaced"] as const).flatMap((outcome) =>
      (["same run", "reload", "dropped after reload"] as const).map((boundary) => ({ outcome, boundary })),
    ),
  )("keeps the original hold after $outcome across $boundary", async ({ outcome, boundary }) => {
    const world = freshWorld({
      plan: ({ fn, parentN }) => (fn === "openPhasedSession" && parentN === 3 ? "hang" : "ok"),
    });
    const retryHash = hashOf(100);
    const cancelHash = hashOf(101);
    let retrying = false;
    let intercepted = false;
    let available = false;
    let retryReceipt: TransactionReceipt | undefined;
    let observe!: () => void;
    const observed = new Promise<void>((resolve) => {
      observe = resolve;
    });
    let retryTx: Parameters<TxGateway["sendTransaction"]>[0] | undefined;
    const gateway: TxGateway = {
      ...world.chain.gateway,
      async sendTransaction(tx) {
        if (retrying && !intercepted) {
          intercepted = true;
          retryTx = tx;
          return retryHash;
        }
        return world.chain.gateway.sendTransaction(tx);
      },
      async waitForReceipt({ hash, onReplaced }) {
        if (hash !== retryHash) return world.chain.gateway.waitForReceipt({ hash });
        if (outcome === "replaced") {
          const call = decodeFunctionData({ abi: sessionFactoryAbi, data: retryTx!.data! });
          if (call.functionName !== "openPhasedSession") throw new Error("Expected an opening transaction.");
          const foreignHash = await world.chain.gateway.sendTransaction({
            ...retryTx!,
            data: encodeFunctionData({
              abi: sessionFactoryAbi,
              functionName: "openPhasedSession",
              args: [call.args[0], call.args[1], "/ipfs/foreign-session"],
            }),
          });
          retryReceipt = await world.chain.gateway.waitForReceipt({ hash: foreignHash });
          onReplaced?.({ reason: "replaced", hash: foreignHash });
        } else {
          retryReceipt = {
            ...minedReceipt([]),
            transactionHash: outcome === "cancelled" ? cancelHash : retryHash,
            status: outcome === "reverted" ? "reverted" : "success",
          };
          if (outcome === "cancelled") onReplaced?.({ reason: "cancelled", hash: cancelHash });
        }
        observe();
        if (boundary === "same run") return retryReceipt;
        return new Promise<TransactionReceipt>(() => {});
      },
      async getReceipt(hash) {
        if (hash === retryHash || hash === retryReceipt?.transactionHash) return available ? retryReceipt! : null;
        return world.chain.gateway.getReceipt(hash);
      },
      async isKnown(hash) {
        if (hash === retryHash || hash === retryReceipt?.transactionHash) return available;
        return world.chain.gateway.isKnown(hash);
      },
    };
    const tab = () => {
      const driver = groupTab({ ...world, gateway, parts: () => groupParts("key-a") });
      drivers.push(driver);
      return driver;
    };

    let driver = tab();
    driver.start();
    await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(1));
    driver.dispose();
    driver = tab();
    retrying = true;
    driver.retry();
    await observed;

    if (boundary !== "same run") {
      driver.dispose();
      driver = tab();
      available = boundary === "reload";
      driver.start();
      await settled(driver);
      if (boundary === "dropped after reload") {
        expect(driver.getProgress().halt?.kind).toBe("held");
        available = true;
        driver.retry();
      }
    }
    await settled(driver);
    expect(driver.getProgress().halt?.kind).toBe("held");
    expect(driver.getProgress().opened).toBe(2);
    expect(
      world.chain.sessions.find((session) => session.metadataUri === "/ipfs/foreign-session")?.children.size ?? 0,
    ).toBe(0);

    world.chain.approveOpen();
    driver.retry();
    await settled(driver);
    expect(driver.getProgress().stage).toBe("complete");
    expect(placesOf(world.chain, world.ipfs).filter((place) => place.startsWith("key-a"))).toEqual([
      "key-a#0",
      "key-a#1",
      "key-a#2",
    ]);
  });
});

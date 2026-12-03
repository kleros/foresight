import { decodeState, type FlowTx, type TxGateway, type TxReplacementReason } from "@foresight/tx-orchestrator";
import { decodeFunctionData, encodeFunctionData } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sessionFactoryAbi } from "@/config/contracts";

import { freshWorld, groupParts, groupTab, hashOf, placesOf } from "./support/groupChain";
import { minedReceipt } from "../../flow/__tests__/support/chainLogs";
import { STEP_ID } from "../../flow/plan";
import type { GroupDeployDriver, GroupRecord } from "../groupDeploy";

const PENDING_HASH = hashOf(100);
const CANCEL_HASH = hashOf(101);
const FOREIGN_METADATA = "/ipfs/a-different-session";
const drivers: GroupDeployDriver[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function replacedOpening(
  reason: TxReplacementReason,
  boundary: "mined" | "wait-fails" | "reload",
  repricedAgain = false,
) {
  const world = freshWorld();
  const observed = deferred();
  let receiptsVisible = true;
  let original: FlowTx | undefined;
  const cancellation = { ...minedReceipt([]), transactionHash: CANCEL_HASH };
  cancellation.to = cancellation.from;

  const sendTransaction = vi.fn<TxGateway["sendTransaction"]>(async (tx) => {
    if (!original) {
      original = tx;
      return PENDING_HASH;
    }
    if (reason !== "repriced") throw new Error("User rejected the request.");
    return world.chain.gateway.sendTransaction(tx);
  });

  const gateway: TxGateway = {
    ...world.chain.gateway,
    sendTransaction,
    getReceipt: async (hash) =>
      !receiptsVisible ? null : hash === CANCEL_HASH ? cancellation : world.chain.gateway.getReceipt(hash),
    isKnown: async (hash) => receiptsVisible && world.chain.gateway.isKnown(hash),
    waitForReceipt: async ({ hash, onReplaced }) => {
      if (hash !== PENDING_HASH) return world.chain.gateway.waitForReceipt({ hash });
      const tx = original!;
      const opening = decodeFunctionData({ abi: sessionFactoryAbi, data: tx.data! });
      if (opening.functionName !== "openPhasedSession") throw new Error("Expected the first session's opening.");

      const replacementHash =
        reason === "cancelled"
          ? CANCEL_HASH
          : await world.chain.gateway.sendTransaction({
              ...tx,
              data:
                reason === "repriced"
                  ? tx.data
                  : encodeFunctionData({
                      abi: sessionFactoryAbi,
                      functionName: "openPhasedSession",
                      args: [opening.args[0], opening.args[1], FOREIGN_METADATA],
                    }),
            });
      onReplaced?.({ reason, hash: repricedAgain ? hashOf(102) : replacementHash });
      if (repricedAgain) onReplaced?.({ reason: "repriced", hash: replacementHash });
      observed.resolve();

      if (boundary === "reload") return new Promise(() => {});
      if (boundary === "wait-fails") throw new Error("Receipt request timed out after the replacement was observed.");
      if (reason === "cancelled") return cancellation;
      return world.chain.gateway.waitForReceipt({ hash: replacementHash });
    },
  };

  const tab = () => {
    const driver = groupTab({ ...world, gateway, parts: () => groupParts("key-a") });
    drivers.push(driver);
    return driver;
  };
  const sentFunctions = () =>
    sendTransaction.mock.calls.map(
      ([tx]) => decodeFunctionData({ abi: sessionFactoryAbi, data: tx.data! }).functionName,
    );
  const saved = () => decodeState<GroupRecord>(world.storage.getItem(world.storage.keys()[0]!)!);
  return {
    ...world,
    tab,
    observed,
    sentFunctions,
    saved,
    setReceiptsVisible: (visible: boolean) => {
      receiptsVisible = visible;
    },
  };
}

const settled = (driver: GroupDeployDriver) =>
  vi.waitFor(() => expect(["halted", "complete"]).toContain(driver.getProgress().stage));

describe("A replaced group opening", () => {
  it.each([
    ["cancelled", "mined"],
    ["replaced", "mined"],
    ["cancelled", "wait-fails"],
    ["replaced", "wait-fails"],
    ["cancelled", "reload"],
    ["replaced", "reload"],
  ] as const)("halts after %s at %s and never adopts that transaction on retry", async (reason, boundary) => {
    const world = replacedOpening(reason, boundary);
    let driver = world.tab();
    driver.start();
    await world.observed.promise;
    if (boundary === "reload") {
      driver.dispose();
      driver = world.tab();
      driver.start();
    }
    await settled(driver);

    expect(driver.getProgress().stage).toBe("halted");
    expect(driver.getProgress().opened).toBe(0);
    expect(world.sentFunctions()).toEqual(["openPhasedSession"]);
    expect(world.saved().members[0]?.snapshot?.sessionId).toBeUndefined();

    driver.retry();
    await settled(driver);

    expect(driver.getProgress().opened).toBe(0);
    expect(world.sentFunctions().every((fn) => fn === "openPhasedSession")).toBe(true);
    expect(world.saved().members[0]?.snapshot?.sessionId).toBeUndefined();
    expect(world.chain.sessions.every((session) => session.children.size === 0)).toBe(true);
    if (reason === "replaced") expect(world.chain.sessions[0]?.metadataUri).toBe(FOREIGN_METADATA);
  });

  it("still rejects the different session when its replacement is then repriced", async () => {
    const world = replacedOpening("replaced", "mined", true);
    const driver = world.tab();
    driver.start();
    await settled(driver);

    expect(driver.getProgress().opened).toBe(0);
    expect(world.sentFunctions()).toEqual(["openPhasedSession"]);
    expect(world.chain.sessions[0]?.children.size).toBe(0);
  });

  it("does not adopt a replacement receipt that appears after its hash was held as unknown", async () => {
    const world = replacedOpening("replaced", "reload");
    const before = world.tab();
    before.start();
    await world.observed.promise;
    before.dispose();

    world.setReceiptsVisible(false);
    const after = world.tab();
    after.start();
    await settled(after);
    expect(after.getProgress().halt?.kind).toBe("held");
    expect(world.saved().members[0]?.steps[STEP_ID.parent]?.status).toBe("unsure");

    world.setReceiptsVisible(true);
    after.retry();
    await settled(after);

    expect(after.getProgress().opened).toBe(0);
    expect(world.sentFunctions().every((fn) => fn === "openPhasedSession")).toBe(true);
    expect(world.saved().members[0]?.snapshot?.sessionId).toBeUndefined();
    expect(world.chain.sessions[0]?.children.size).toBe(0);
  });

  it("continues the intended session when the opening is only repriced", async () => {
    const world = replacedOpening("repriced", "mined");
    const driver = world.tab();
    driver.start();
    await settled(driver);

    expect(driver.getProgress().stage).toBe("complete");
    expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", "key-a#1", "key-a#2"]);
    expect(world.chain.sessions.every((session) => session.children.size === session.outcomes.length)).toBe(true);
  });
});

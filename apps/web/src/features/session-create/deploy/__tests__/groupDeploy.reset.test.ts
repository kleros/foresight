import { createMemoryStorage, type TxGateway } from "@foresight/tx-orchestrator";
import { describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { DEPLOYER, FACTORY } from "../../flow/__tests__/support/chainLogs";
import { NOW_MS } from "../../flow/__tests__/support/deployFixtures";
import { fakeIpfs } from "../../flow/__tests__/support/ipfs";
import { splitDraft, type SplitPart } from "../../utils/splitDraft";
import { createGroupDeploy } from "../groupDeploy";
import { toDeployInput, toMetadataInput } from "../toDeployInput";

const sendTransaction = vi.fn(() => Promise.reject(new Error("User rejected the request.")));

/** A wallet that refuses every transaction. */
const refusingGateway: TxGateway = {
  sendTransaction,
  waitForReceipt: () => Promise.reject(new Error("nothing mined")),
  getReceipt: () => Promise.resolve(null),
  isKnown: () => Promise.resolve(false),
};

function driverOver(storage = createMemoryStorage(), partition: () => SplitPart[]) {
  return createGroupDeploy({
    gateway: refusingGateway,
    uploader: fakeIpfs().uploader,
    ctx: () => ({ chainId: 31337, factory: FACTORY, deployer: DEPLOYER }),
    storage,
    flowId: "group-reset-test",
    partition,
    sources: (part) => ({
      deploy: toDeployInput(part.draft),
      metadata: toMetadataInput(part.draft),
      images: { hero: new File(["hero"], "hero.jpg", { type: "image/jpeg" }) },
    }),
    now: () => NOW_MS,
    chainTime: () => Promise.resolve(Math.floor(NOW_MS / 1000)),
  });
}

const parts = (key: string) =>
  splitDraft(wideDraft(41, { multi: true }), { questions: partQuestions(2), groupKey: key });

describe("A group deploy", () => {
  it("reports a partition it cannot build, before anything is stored", () => {
    const storage = createMemoryStorage();
    const driver = driverOver(storage, () => {
      throw new Error("The split has 2 parts and 0 questions.");
    });

    driver.start();

    expect(driver.getProgress()).toMatchObject({
      stage: "halted",
      members: [],
      failure: { message: expect.stringContaining("2 parts"), retryable: true },
    });
    expect(storage.keys()).toEqual([]);
  });

  it("deploys nothing when the partition cannot be stored, on the first press or the next", async () => {
    const storage = createMemoryStorage();
    const full = {
      ...storage,
      setItem: () => {
        throw new Error("The quota has been exceeded.");
      },
    };
    sendTransaction.mockClear();
    const driver = driverOver(full, () => parts("key-a"));

    driver.start();
    expect(driver.getProgress()).toMatchObject({ stage: "halted", members: [], failure: { retryable: true } });
    driver.start();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(driver.getProgress().members).toEqual([]);
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  it("forgets the group and its stopped member on reset, so the next start splits again", async () => {
    const storage = createMemoryStorage();
    const partition = vi.fn(() => parts("key-a"));
    const driver = driverOver(storage, partition);

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("halted"));
    expect(storage.keys().length).toBeGreaterThan(0);

    driver.reset();

    expect(driver.getProgress()).toEqual({ stage: "idle", members: [], failure: undefined });
    expect(storage.keys()).toEqual([]);

    driver.start();
    expect(partition).toHaveBeenCalledTimes(2);
    driver.dispose();
  });

  it("shows a stored group as soon as it is built, before any start", async () => {
    const storage = createMemoryStorage();
    const before = driverOver(storage, () => parts("key-a"));
    before.start();
    await vi.waitFor(() => expect(before.getProgress().stage).toBe("halted"));
    before.dispose();

    const after = driverOver(storage, () => parts("key-b"));

    expect(after.getProgress()).toMatchObject({
      stage: "idle",
      members: [
        { state: "pending", question: partQuestions(2)[0] },
        { state: "pending", question: partQuestions(2)[1] },
      ],
    });
  });
});

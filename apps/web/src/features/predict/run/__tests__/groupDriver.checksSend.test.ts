import { afterEach, describe, expect, it, vi } from "vitest";

import { isBatch } from "./support/groupChain";
import { groupHarness, toRest, type GroupHarness } from "./support/groupHarness";
import { WAD } from "../../flow/__tests__/support/fakes";

const harnesses: GroupHarness[] = [];
afterEach(() => {
  for (const h of harnesses.splice(0)) h.disposeAll();
});

const creditsHarness = () => {
  const h = groupHarness({
    moved: [1, 1],
    shares: [WAD, WAD],
    credits: { owner: 2n * WAD, executor: 0n },
    funding: {
      deposit: 0n,
      depositNative: false,
      collateralIn: 0n,
      collateralBefore: 0n,
      creditsFromEoa: 2n * WAD,
      creditsToSpend: 2n * WAD,
    },
  });
  harnesses.push(h);
  return h;
};

describe("a recovered group run's unread send", () => {
  it("is reported while a batch's wallet prompt was open when the tab closed", async () => {
    const h = creditsHarness();
    h.holdPrompt(isBatch);
    const first = h.open();
    first.start();
    await vi.waitFor(() => expect(first.getProgress().stage).toBe("signing"));
    first.dispose();

    const second = h.open();
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));

    expect(second.getProgress()).toMatchObject({
      checksSend: true,
      subRuns: [{ state: "running", batchesDone: 0 }, { state: "pending" }],
    });
    expect(second.getProgress().mayDiscard).toBeUndefined();
  });

  it("is not reported once the wallet refused the batch", async () => {
    const h = creditsHarness();
    h.reject(isBatch);
    const first = h.open();
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("rejected"));
    await toRest(first);
    first.dispose();

    const second = h.open();
    second.recover();
    await toRest(second);

    expect(second.getProgress().recovered).toBeDefined();
    expect(second.getProgress().checksSend).toBeUndefined();
    expect(second.getProgress().mayDiscard).toBe(true);
  });
});

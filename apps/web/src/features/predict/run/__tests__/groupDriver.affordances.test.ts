import { afterEach, describe, expect, it, vi } from "vitest";

import { isBatch } from "./support/groupChain";
import { GROUP_ID, groupHarness, nthBatchOf, toRest, type GroupHarness } from "./support/groupHarness";
import { WAD } from "../../flow/__tests__/support/fakes";
import { cash } from "../../flow/__tests__/support/group";
import { readJournal } from "../groupJournal";

/** `mayRetry` and `mayDiscard` say what `retry()` and `reset()` would do, so the popup offers only what acts. */

const harnesses: GroupHarness[] = [];
afterEach(() => {
  for (const h of harnesses.splice(0)) h.disposeAll();
});

const harness = (opts: Parameters<typeof groupHarness>[0] = {}) => {
  const h = groupHarness(opts);
  harnesses.push(h);
  return h;
};

describe("a group run's retry and discard affordances", () => {
  it("offers neither while a send waits at the wallet, and reset does nothing then", async () => {
    const h = harness({ moved: [1, 1, 1] });
    const release = h.holdPrompt(isBatch);
    const driver = h.open();
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("signing"));

    expect(driver.getProgress().mayRetry).toBeUndefined();
    expect(driver.getProgress().mayDiscard).toBeUndefined();
    driver.reset();
    expect(readJournal(h.store, GROUP_ID)).not.toBeNull();

    release();
    await toRest(driver);
  });

  it("offers both after a rejected batch, and each acts", async () => {
    const h = harness({ moved: [1, 6, 1] });
    let rejecting = true;
    const second = nthBatchOf(h, "session-1", 2);
    h.reject((tx) => rejecting && second(tx));
    const driver = h.open();
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("rejected"));

    expect(driver.getProgress()).toMatchObject({ mayRetry: true, mayDiscard: true });
    rejecting = false;
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
    expect(driver.getProgress().mayRetry).toBeUndefined();
  });

  it("discards a rejected run on reset, as mayDiscard said", async () => {
    const h = harness({ moved: [1, 6, 1] });
    h.reject(nthBatchOf(h, "session-1", 2));
    const driver = h.open();
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().mayDiscard).toBe(true));

    driver.reset();

    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("idle"));
    expect(readJournal(h.store, GROUP_ID)).toBeNull();
  });

  it("offers no retry for a stop retry() ignores: the wallet short of the group's draw", async () => {
    // the request counts on 2.5 sDAI already in the trade wallet, which holds 1
    const h = harness({
      moved: [1, 1, 1],
      funding: { ...cash(3n * WAD), deposit: WAD / 2n, collateralBefore: (5n * WAD) / 2n },
      collateral: WAD,
    });
    const driver = h.open();
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("balance"));
    const sent = h.chain.sent.length;

    expect(driver.getProgress().mayRetry).toBeUndefined();
    driver.retry();
    await toRest(driver);
    expect(driver.getProgress().failure?.reason).toBe("balance");
    expect(h.chain.sent).toHaveLength(sent);
  });
});

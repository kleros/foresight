import { createFlowRunStore, createMemoryStorage } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isBatch, isDeposit, namesAny, parentSplits, sessionsOf } from "./support/groupChain";
import { chainState, fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import type { PredictOption } from "../../flow/types";
import { sqrtPriceX96FromPrice } from "../../utils/poolMath";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

const atEstimate = (option: PredictOption) => {
  const base = chainState();
  return chainState({
    pools: {
      up: { ...base.pools.up, sqrtPriceX96: sqrtPriceX96FromPrice(option.targetPriceWad, true) },
      down: { ...base.pools.down, sqrtPriceX96: sqrtPriceX96FromPrice(WAD - option.targetPriceWad, true) },
    },
  });
};

function scenario(reason: "no-route" | "at-estimates") {
  const group = members([1, 6, 1]);
  const sixth = group[1]!.options[5]!;
  let afterFirstBatch = false;
  const chain = groupChain(group, {
    onSend: (tx) => {
      if (sessionsOf(tx, group).includes("session-1")) afterFirstBatch = true;
    },
    state: (option) =>
      afterFirstBatch && reason === "at-estimates" && option.childMarket === sixth.childMarket
        ? atEstimate(option)
        : chainState(),
  });
  const store = createFlowRunStore({ storage: createMemoryStorage() });
  const quoter = fakeQuoter({
    refuse: (request) =>
      afterFirstBatch && reason === "no-route" && namesAny([request.tokenIn, request.tokenOut], [sixth]),
  });
  const run = () => {
    const driver = createGroupPredictRun({
      gateway: chain.gateway,
      reader: chain.reader,
      quoter,
      groupId: "group-run",
      store,
      members: () => group,
      request: () => groupRequest(cash(3n * WAD), [WAD, WAD, WAD]),
    });
    drivers.push(driver);
    return driver;
  };
  return { group, chain, store, run };
}

describe("group sessions that stop after a settled batch", () => {
  it.each(["no-route", "at-estimates"] as const)("continues later sessions after %s in batch 2", async (reason) => {
    const { group, chain, store, run } = scenario(reason);
    const driver = run();
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns).toMatchObject([
      { sessionId: "session-0", state: "settled", share: WAD, batches: 1, batchesDone: 1 },
      { sessionId: "session-1", state: "partial", share: WAD, stopped: reason, batches: 2, batchesDone: 1 },
      { sessionId: "session-2", state: "settled", share: WAD, batches: 1, batchesDone: 1 },
    ]);
    expect(driver.getProgress().subRuns[1]!.idle).toBeUndefined();
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([
      ["session-0"],
      ["session-1"],
      ["session-2"],
    ]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual(
      group.map((member) => ({ market: member.ctx.parentMarket, amount: WAD })),
    );
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.balances.collateral).toBe(0n);
    expect(store.list()).toEqual([]);
  });

  it("recovers after recording a partial session without splitting it again", async () => {
    const { group, chain, store, run } = scenario("no-route");
    const first = run();
    first.subscribe(() => {
      if (first.getProgress().subRuns[1]?.state === "partial") first.dispose();
    });
    first.start();
    await vi.waitFor(() => expect(first.getProgress().subRuns[1]?.state).toBe("partial"));
    expect(chain.sent.filter(isBatch)).toHaveLength(2);

    const second = run();
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
    expect(second.getProgress().subRuns[1]).toMatchObject({
      state: "partial",
      stopped: "no-route",
      share: WAD,
      batches: 2,
      batchesDone: 1,
    });
    second.resume();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toHaveLength(3);
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([
      ["session-0"],
      ["session-1"],
      ["session-2"],
    ]);
    expect(store.list()).toEqual([]);
  });
});

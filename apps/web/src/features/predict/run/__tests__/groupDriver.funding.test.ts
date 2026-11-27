import { createFlowRunStore, createMemoryStorage, type FlowRunStore, type FlowTx } from "@foresight/tx-orchestrator";
import { decodeFunctionData, parseAbi } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isDeposit, parentSplits, sessionsOf } from "./support/groupChain";
import { chainState, fakeCreditsQuoter, fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import type { GroupMember } from "../../flow/group";
import type { PredictOption } from "../../flow/types";
import { sqrtPriceX96FromPrice } from "../../utils/poolMath";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);
const transferred = (tx: FlowTx) => decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args[1];

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function run(chain: ReturnType<typeof groupChain>, group: readonly GroupMember[], store: FlowRunStore) {
  const driver = createGroupPredictRun({
    gateway: chain.gateway,
    reader: chain.reader,
    quoter: fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-run",
    store,
    members: () => group,
    request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
  });
  drivers.push(driver);
  return driver;
}

const atEstimate = (each: PredictOption) => {
  const base = chainState();
  return chainState({
    pools: {
      up: { ...base.pools.up, sqrtPriceX96: sqrtPriceX96FromPrice(each.targetPriceWad, true) },
      down: { ...base.pools.down, sqrtPriceX96: sqrtPriceX96FromPrice(WAD - each.targetPriceWad, true) },
    },
  });
};

describe("createGroupPredictRun's funding when the first session cannot trade", () => {
  it("reports the first session idle and signs the one deposit in the next", async () => {
    const group = members([1, 1]);
    const first = new Set(group[0]!.options.map((each) => each.childMarket));
    const chain = groupChain(group, {
      state: (each) => (first.has(each.childMarket) ? atEstimate(each) : chainState()),
    });
    const driver = run(chain, group, createFlowRunStore({ storage: createMemoryStorage() }));

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(driver.getProgress().subRuns.map((each) => [each.sessionId, each.state, each.idle])).toEqual([
      ["session-0", "idle", "at-estimates"],
      ["session-1", "settled", undefined],
    ]);
    expect(chain.sent.filter(isDeposit).map(transferred)).toEqual([2n * WAD]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-0"))).toEqual([]);
    expect(chain.balances.collateral).toBe(WAD);
  });
});

describe("createGroupPredictRun's stored records", () => {
  it("stores each sub-run under its own flow and step ids", async () => {
    const group = members([1, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    const chain = groupChain(group, { rejects: (tx) => sessionsOf(tx, group).includes("session-1") });
    const driver = run(chain, group, store);

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("rejected"));

    expect(store.load("group-run/session-0")).toBeNull();
    const stopped = store.load("group-run/session-1");
    expect(stopped?.steps.map((step) => step.stepId)).toEqual(["session-1/create-wallet", "session-1/predict-1"]);
  });

  it("stops before the next sub-run, and keeps no group record, when the record cannot be written", async () => {
    const group = members([1, 1]);
    const storage = createMemoryStorage();
    let groupWrites = 0;
    const store = createFlowRunStore({
      storage: {
        ...storage,
        setItem: (key, value) => {
          if (key.endsWith(".group-run") && ++groupWrites > 1) throw new Error("QuotaExceededError");
          storage.setItem(key, value);
        },
      },
    });
    const chain = groupChain(group);
    const driver = run(chain, group, store);

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe("storage"));

    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-0"))).toHaveLength(1);
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-1"))).toEqual([]);
    expect(store.load("group-run")).toBeNull();
  });
});

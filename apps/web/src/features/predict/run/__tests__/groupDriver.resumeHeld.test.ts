import { createFlowRunStore, createMemoryStorage } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isBatch, sessionsOf } from "./support/groupChain";
import { chainState, fakeCreditsQuoter, poolQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import type { OptionChainState, PredictOption } from "../../flow/types";
import { SLIPPAGE_BPS } from "../../oracle/tolerances";
import { previewTrades, type PreviewTrades } from "../../utils/plan";
import { createGroupPredictRun, type GroupHeldTo, type GroupPredictDriver } from "../groupDriver";

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

const AS_SHOWN = chainState();
const DEEPER = chainState({ pools: { ...AS_SHOWN.pools, up: { ...AS_SHOWN.pools.up, liquidity: 2n * WAD } } });

const planOn = (state: OptionChainState, option: PredictOption, split: bigint): PreviewTrades =>
  previewTrades(
    {
      pools: state.pools,
      targetPriceWad: option.targetPriceWad,
      held: state.held,
      splitAmount: state.underlying + split,
    },
    SLIPPAGE_BPS,
  )!;

/** Session 1's pools deepen once session 0 sends, so a run held to the plans shown first stops at moved in session 1. */
function world() {
  const group = members([1, 1]);
  const [a] = group[0]!.options;
  const [b] = group[1]!.options;
  let deepened = false;
  const state = () => (deepened ? DEEPER : AS_SHOWN);
  const chain = groupChain(group, {
    state,
    onSend: (tx) => {
      if (sessionsOf(tx, group).includes("session-0")) deepened = true;
    },
  });
  const store = createFlowRunStore({ storage: createMemoryStorage() });
  const open = () => {
    const driver = createGroupPredictRun({
      gateway: chain.gateway,
      reader: chain.reader,
      quoter: poolQuoter([a!, b!], state),
      creditsQuoter: fakeCreditsQuoter(),
      groupId: "group-resume-held",
      store,
      members: () => group,
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });
    drivers.push(driver);
    return driver;
  };
  const held: GroupHeldTo = {
    "session-0": { plans: { [a!.childMarket.toLowerCase()]: planOn(AS_SHOWN, a!, WAD) } },
    "session-1": { plans: { [b!.childMarket.toLowerCase()]: planOn(AS_SHOWN, b!, WAD) } },
  };
  const sentIn = (sessionId: string) =>
    chain.sent.filter((tx) => isBatch(tx) && sessionsOf(tx, group).includes(sessionId)).length;
  return { open, held, sentIn };
}

describe("createGroupPredictRun's resume with no hold given", () => {
  it("keeps the hold the run already has, so a session whose pools moved stops at moved again", async () => {
    const { open, held, sentIn } = world();
    const first = open();
    first.start(held);
    await vi.waitFor(() => expect(first.getProgress().stage).toBe("moved"));
    first.dispose();

    const second = open();
    // a stored record is taken up for review, keeping the hold `start` was given
    second.start(held);
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));
    second.resume();

    await vi.waitFor(() => expect(second.getProgress().stage).toBe("moved"));
    expect(second.getProgress().subRuns.map((sub) => sub.state)).toEqual(["settled", "moved"]);
    expect(sentIn("session-1")).toBe(0);
  });

  it("reports the moved session's hold beside what moved", async () => {
    const { open, held } = world();
    const driver = open();
    driver.start(held);
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    const moved = driver.getProgress().subRuns.find((sub) => sub.state === "moved")!;
    expect(moved.held).toEqual(held["session-1"]);
    expect(moved.moved?.markets).toHaveLength(1);
  });
});

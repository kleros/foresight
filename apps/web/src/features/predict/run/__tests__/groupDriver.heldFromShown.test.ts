import { createFlowRunStore, createMemoryStorage } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { creditsBurned, groupChain, isBatch, isDeposit, sessionsOf } from "./support/groupChain";
import { chainState, fakeCreditsQuoter, poolQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { groupRequest, members } from "../../flow/__tests__/support/group";
import { shareSlices, type GroupMember, type GroupRequest } from "../../flow/group";
import { previewCreditsSwap } from "../../flow/plan";
import type { OptionChainState, PredictOption, PredictReader } from "../../flow/types";
import { previewTrades } from "../../utils/plan";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";
import { groupHeldTo, sliceSplit, type ShownPricing } from "../groupHeld";

/**
 * The popup's path from what each question's Details showed to `start(held)`, against the real group driver: each
 * session priced at what its own slice splits, its credits swap quoted for its own credits.
 */

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

/** The fakes' pools, which the pool quoter quotes as the plans price them. */
const AS_SHOWN = chainState();

function run(
  chain: ReturnType<typeof groupChain>,
  group: readonly GroupMember[],
  request: GroupRequest,
  state: (option: PredictOption) => OptionChainState = () => AS_SHOWN,
) {
  const driver = createGroupPredictRun({
    gateway: chain.gateway,
    reader: chain.reader,
    quoter: poolQuoter(
      group.flatMap((member) => member.options),
      state,
    ),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-held",
    store: createFlowRunStore({ storage: createMemoryStorage() }),
    members: () => group,
    request: () => request,
  });
  drivers.push(driver);
  return driver;
}

/** Each session's Details as the popup prices them now: its credits quote, then its plans at its slice's split. */
async function shownNow(group: readonly GroupMember[], request: GroupRequest, reader: PredictReader) {
  const slices = shareSlices(request.shares, request.creditsToSpend);
  const shown: Record<string, ShownPricing> = {};
  for (const [index, member] of group.entries()) {
    const slice = slices[index]!;
    if (slice.share === 0n) continue;
    const credits =
      slice.credits > 0n
        ? await previewCreditsSwap(member.ctx, slice.credits, request.slippage.creditsBps, {
            reader,
            creditsQuoter: fakeCreditsQuoter(),
          })
        : undefined;
    const split = sliceSplit(slice, credits)!;
    const states = await reader.optionStates({ options: [...member.options], executor: member.ctx.executor });
    const plans = Object.fromEntries(
      member.options.flatMap((option, at) => {
        const state = states[at]!;
        const trades = previewTrades(
          {
            pools: state.pools,
            targetPriceWad: option.targetPriceWad,
            held: state.held,
            splitAmount: state.underlying + split,
          },
          request.slippage.tradeBps,
        );
        return trades ? [[option.childMarket.toLowerCase(), trades]] : [];
      }),
    );
    shown[member.sessionId] = { slice, ...request.slippage, plans, ...(credits ? { credits } : {}) };
  }
  return {
    sessions: group.map((member, index) => ({ sessionId: member.sessionId, slice: slices[index]! })),
    shown,
  };
}

describe("a group run held to what each question's Details showed (F16, F33)", () => {
  it("completes with credits spread over two sessions when nothing moved", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { state: () => AS_SHOWN, credits: { owner: 0n, executor: 3n * WAD } });
    const request = groupRequest(
      {
        deposit: WAD,
        depositNative: false,
        collateralIn: WAD,
        collateralBefore: 0n,
        creditsFromEoa: 0n,
        creditsToSpend: 3n * WAD,
      },
      [2n * WAD, 2n * WAD],
    );
    const { sessions, shown } = await shownNow(group, request, chain.reader);
    const driver = run(chain, group, request);

    driver.start(groupHeldTo(sessions, shown, request.slippage));
    await vi.waitFor(() => expect(["complete", "moved", "halted"]).toContain(driver.getProgress().stage));

    expect(driver.getProgress().stage).toBe("complete");
    expect(driver.getProgress().subRuns.map((sub) => sub.state)).toEqual(["settled", "settled"]);
    expect(chain.sent.filter(isBatch).map(creditsBurned)).toEqual([2n * WAD, WAD]);
  });

  it("stops sub-run B at moved when its pools move after A's batch", async () => {
    const DEEPER = chainState({ pools: { ...AS_SHOWN.pools, up: { ...AS_SHOWN.pools.up, liquidity: 2n * WAD } } });
    let moved = false;
    const state = () => (moved ? DEEPER : AS_SHOWN);
    const group = members([1, 1]);
    const chain = groupChain(group, {
      state,
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) moved = true;
      },
    });
    const request = groupRequest(
      {
        deposit: 2n * WAD,
        depositNative: false,
        collateralIn: 2n * WAD,
        collateralBefore: 0n,
        creditsFromEoa: 0n,
        creditsToSpend: 0n,
      },
      [WAD, WAD],
    );
    const { sessions, shown } = await shownNow(group, request, chain.reader);
    const driver = run(chain, group, request, state);

    driver.start(groupHeldTo(sessions, shown, request.slippage));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(driver.getProgress().subRuns.map((sub) => sub.state)).toEqual(["settled", "moved"]);
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-1"))).toEqual([]);
  });

  it("stops a session its Details never priced at moved, before it signs", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { state: () => AS_SHOWN });
    const request = groupRequest(
      {
        deposit: 2n * WAD,
        depositNative: false,
        collateralIn: 2n * WAD,
        collateralBefore: 0n,
        creditsFromEoa: 0n,
        creditsToSpend: 0n,
      },
      [WAD, WAD],
    );
    const { sessions, shown } = await shownNow(group, request, chain.reader);
    delete shown["session-1"];
    const driver = run(chain, group, request);

    driver.start(groupHeldTo(sessions, shown, request.slippage));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(driver.getProgress().subRuns.map((sub) => sub.state)).toEqual(["settled", "moved"]);
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-1"))).toEqual([]);
  });

  it("stops the first session, which carries the deposit, at moved when its Details never priced it", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group, { state: () => AS_SHOWN });
    const request = groupRequest(
      {
        deposit: 2n * WAD,
        depositNative: false,
        collateralIn: 2n * WAD,
        collateralBefore: 0n,
        creditsFromEoa: 0n,
        creditsToSpend: 0n,
      },
      [WAD, WAD],
    );
    const { sessions, shown } = await shownNow(group, request, chain.reader);
    delete shown["session-0"];
    const driver = run(chain, group, request);

    driver.start(groupHeldTo(sessions, shown, request.slippage));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(driver.getProgress().subRuns.map((sub) => sub.state)).toEqual(["moved", "pending"]);
    expect(chain.sent.filter(isDeposit)).toEqual([]);
    expect(chain.sent).toEqual([]);
  });

  it("names the options still to land when a later batch stops at moved", async () => {
    const DEEPER = chainState({ pools: { ...AS_SHOWN.pools, up: { ...AS_SHOWN.pools.up, liquidity: 2n * WAD } } });
    const group = members([3]);
    const second = group[0]!.options[1]!.childMarket;
    let landed = false;
    const state = (option: PredictOption) => (landed && option.childMarket === second ? DEEPER : AS_SHOWN);
    const chain = groupChain(group, {
      state,
      blockGasLimit: 1n,
      onSend: (tx) => {
        if (isBatch(tx)) landed = true;
      },
    });
    const request = groupRequest(
      {
        deposit: WAD,
        depositNative: false,
        collateralIn: WAD,
        collateralBefore: 0n,
        creditsFromEoa: 0n,
        creditsToSpend: 0n,
      },
      [WAD],
    );
    const { sessions, shown } = await shownNow(group, request, chain.reader);
    const markets = group[0]!.options.map((option) => option.childMarket.toLowerCase());
    const driver = run(chain, group, request, state);

    driver.start(groupHeldTo(sessions, shown, request.slippage));
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("moved"));

    expect(driver.getProgress().subRuns[0]).toMatchObject({
      state: "moved",
      batches: 3,
      batchesDone: 1,
      unsettled: markets.slice(1),
    });
  });
});

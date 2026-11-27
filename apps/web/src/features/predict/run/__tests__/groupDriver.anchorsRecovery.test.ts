import { createFlowRunStore, createMemoryStorage, type FlowRunStore } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isBatch, isDeposit, namesAny, parentSplits, sessionsOf } from "./support/groupChain";
import { entryOf } from "./support/groupHarness";
import { addresses, fakeCreditsQuoter, fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import type { GroupMember, GroupRequest } from "../../flow/group";
import type { PredictCtx } from "../../flow/types";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";
import type { JournalEntry } from "../groupJournal";

const GROUP_ID = "group-run";
const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

function run(args: {
  chain: ReturnType<typeof groupChain>;
  group: () => readonly GroupMember[];
  request: GroupRequest;
  store?: FlowRunStore;
  quoter?: ReturnType<typeof fakeQuoter>;
}) {
  const driver = createGroupPredictRun({
    gateway: args.chain.gateway,
    reader: args.chain.reader,
    quoter: args.quoter ?? fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: GROUP_ID,
    store: args.store ?? createFlowRunStore({ storage: createMemoryStorage() }),
    members: args.group,
    request: () => args.request,
  });
  drivers.push(driver);
  return driver;
}

describe("group anchors before the next session signs", () => {
  const changes: [string, (ctx: PredictCtx) => PredictCtx, string][] = [
    ["chain", (ctx) => ({ ...ctx, chainId: ctx.chainId + 1 }), "wrong-chain"],
    ["native deposit adapter", (ctx) => ({ ...ctx, sDaiAdapter: addresses.owner }), "sessions-changed"],
    ...(["token", "manager", "wxdai", "swaprRouter"] as const).map(
      (key): [string, (ctx: PredictCtx) => PredictCtx, string] => [
        `credits ${key}`,
        (ctx) => ({ ...ctx, credits: { ...ctx.credits!, [key]: addresses.owner } }),
        "sessions-changed",
      ],
    ),
  ];

  it.each(changes)("halts when the %s changes, then retries the frozen session", async (_, change, reason) => {
    const group = members([1, 1]);
    let live: readonly GroupMember[] = group;
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) {
          live = [group[0]!, { ...group[1]!, ctx: change(group[1]!.ctx) }];
        }
      },
    });
    const driver = run({ chain, group: () => live, request: groupRequest(cash(2n * WAD), [WAD, WAD]) });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure?.reason).toBe(reason));

    expect(driver.getProgress().subRuns.map(({ state }) => state)).toEqual(["settled", "pending"]);
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([["session-0"]]);

    live = group;
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[0]!.ctx.parentMarket, amount: WAD },
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
  });
});

describe("group recovery within one session", () => {
  it("restores namespaced settled batches without quoting or splitting them again", async () => {
    const group = members([10, 1]);
    const store = createFlowRunStore({ storage: createMemoryStorage() });
    let batchesA = 0;
    let rejectRest = true;
    const chain = groupChain(group, {
      rejects: (tx) => rejectRest && batchesA === 1 && sessionsOf(tx, group).includes("session-0"),
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) batchesA += 1;
      },
    });
    const request = groupRequest(cash(2n * WAD), [WAD, WAD]);
    const first = run({ chain, group: () => group, request, store });

    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("rejected"));

    const entry = entryOf(store, GROUP_ID, "session-0");
    expect(entry?.state).toBe("open");
    const stored = (entry as Extract<JournalEntry, { state: "open" }>).run;
    expect(stored.steps.map(({ stepId, outcome }) => [stepId, outcome.status])).toEqual([
      ["session-0/create-wallet", "skipped"],
      ["session-0/deposit", "confirmed"],
      ["session-0/predict-1", "confirmed"],
      ["session-0/predict-2", "pending"],
    ]);
    expect(first.getProgress().subRuns[0]).toMatchObject({ batches: 2, batchesDone: 1 });
    first.dispose();

    rejectRest = false;
    const quoter = fakeQuoter();
    const second = run({ chain, group: () => group, request, store, quoter });
    const signed = chain.sent.length;
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("review"));

    expect(chain.sent).toHaveLength(signed);
    expect(second.getProgress().subRuns[0]).toMatchObject({ batches: 2, batchesDone: 1 });
    second.resume();
    await vi.waitFor(() => expect(second.getProgress().stage).toBe("complete"));

    const settledOptions = group[0]!.options.slice(0, stored.snapshot.optionsPerBatch);
    expect(
      namesAny(
        quoter.requests.flatMap(({ tokenIn, tokenOut }) => [tokenIn, tokenOut]),
        settledOptions,
      ),
    ).toBe(false);
    expect(chain.sent.filter(isDeposit)).toHaveLength(1);
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([
      ["session-0"],
      ["session-0"],
      ["session-1"],
    ]);
    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[0]!.ctx.parentMarket, amount: WAD },
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(store.list()).toEqual([]);
  });
});

describe("group request isolation", () => {
  it("keeps the reviewed slippage when the form mutates its original settings after the first session signs", async () => {
    const group = members([1, 1]);
    const request = groupRequest(cash(2n * WAD), [WAD, WAD]);
    const reviewedSlippage = request.slippage.tradeBps;
    const quoter = fakeQuoter();
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) request.slippage.tradeBps = 1_000;
      },
    });
    const driver = run({ chain, group: () => group, request, quoter });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    const nextQuotes = quoter.requests.filter(({ tokenIn, tokenOut }) =>
      namesAny([tokenIn, tokenOut], group[1]!.options),
    );
    expect(nextQuotes.length).toBeGreaterThan(0);
    expect(new Set(nextQuotes.map(({ slippageBps }) => slippageBps))).toEqual(new Set([reviewedSlippage]));
  });

  it("keeps each share when the form mutates its original shares array after the first session signs", async () => {
    const group = members([1, 1]);
    const shares = [WAD, WAD];
    const request = groupRequest(cash(2n * WAD), shares);
    const chain = groupChain(group, {
      collateral: 2n * WAD,
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) {
          shares[0] = WAD / 2n;
          shares[1] = (3n * WAD) / 2n;
        }
      },
    });
    const driver = run({ chain, group: () => group, request });

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(chain.sent.flatMap((tx) => parentSplits(tx, group))).toEqual([
      { market: group[0]!.ctx.parentMarket, amount: WAD },
      { market: group[1]!.ctx.parentMarket, amount: WAD },
    ]);
    expect(driver.getProgress().subRuns.map(({ share }) => share)).toEqual([WAD, WAD]);
  });
});

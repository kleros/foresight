import { getAddress, type Address } from "viem";
import { describe, expect, it } from "vitest";

import { planGroup, shareSlices, splitShares } from "@/features/predict/flow/group";
import type { CreditsSwapPreview } from "@/features/predict/flow/types";
import type { GroupPredictProgress } from "@/features/predict/run/groupDriver";
import { groupHeldTo, sliceSplit } from "@/features/predict/run/groupHeld";
import type { ShownPlans } from "@/features/predict/run/types";
import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { groupBlocker, groupPicks, placedOf, shareRows, toGroupMembers } from "../groupPredict";
import {
  closeDiscards,
  groupFailureText,
  groupStatusLine,
  groupSteps,
  mainAction,
  placedNote,
} from "../groupPredictCopy";
import type { MemberRead } from "../MemberEvents";

const SDAI = "0xaf204776c7245bF4147c2612BF6e5972Ee483701" as Address;
const WAD = 10n ** 18n;

function detail(id: string, outcomeCount: number, collateral: Address | null = SDAI): SessionDetail {
  const base = groupSession(id, outcomeCount);
  return {
    ...base,
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: "0x0000000000000000000000000000000000000001",
    description: null,
    iconUri: null,
    heroUri: null,
    question: `Which events of ${id} rate highest?`,
    itemName: "event",
    itemNamePlural: "events",
    metadataResolved: true,
    deployedChildCount: outcomeCount,
    setupComplete: true,
    collateralToken: collateral,
    collateralSymbol: "sDAI",
    collateralDecimals: 18,
    invalidToken: null,
    blocks: [],
  };
}

function read(session: SessionDetail, overrides: Partial<MemberRead> = {}): MemberRead {
  return {
    detail: session,
    failed: false,
    status: "trading",
    chart: [],
    chartFailed: false,
    figures: undefined,
    marketEstimates: Object.fromEntries(session.options.map((option) => [option.market.toLowerCase(), 50])),
    marketUnknown: false,
    hasLiquidity: true,
    parentInvalid: false,
    ...overrides,
  };
}

const estimatesFor = (session: SessionDetail, values: Record<number, number>) => ({
  [session.parentMarket.toLowerCase()]: Object.fromEntries(
    Object.entries(values).map(([index, value]) => [session.options[Number(index)]!.market.toLowerCase(), value]),
  ),
});

const [a, b, c] = [detail("6", 5), detail("7", 10), detail("8", 4)];
const reads = [read(a), read(b), read(c)];
const estimates = { ...estimatesFor(a, { 0: 70 }), ...estimatesFor(b, { 1: 72, 2: 30 }), ...estimatesFor(c, {}) };
const blocker = (overrides: Partial<Parameters<typeof groupBlocker>[0]> = {}) =>
  groupBlocker({
    reads,
    picks: groupPicks(reads, estimates),
    connected: true,
    hasStoredRun: false,
    indexerBehind: false,
    ...overrides,
  });

describe("a grouped prediction's picks", () => {
  it("takes each member's estimates away from its own market, in group order", () => {
    const picks = groupPicks(reads, estimates)!;
    expect(picks.map((pick) => pick.selected.map((estimate) => estimate.scale.market))).toEqual([
      [a.options[0]!.market],
      [b.options[1]!.market, b.options[2]!.market],
      [],
    ]);
  });

  it("waits for every member", () => {
    expect(groupPicks([reads[0], undefined, reads[2]], estimates)).toBeNull();
  });

  it("leaves out the estimates of a member that is not trading or has no liquidity", () => {
    const picks = groupPicks([read(a, { status: "closed" }), read(b, { hasLiquidity: false }), reads[2]], estimates)!;
    expect(picks.every((pick) => pick.selected.length === 0)).toBe(true);
  });

  it("gives the share review one row per member, named by its question, counting what it moves", () => {
    expect(shareRows(groupPicks(reads, estimates)!)).toEqual([
      { sessionId: "6", title: "Which events of 6 rate highest?", moved: 1 },
      { sessionId: "7", title: "Which events of 7 rate highest?", moved: 2 },
      { sessionId: "8", title: "Which events of 8 rate highest?", moved: 0 },
    ]);
  });

  it("builds members the group planner accepts, with the split the review shows (P16, P18)", () => {
    const picks = groupPicks(reads, estimates)!;
    const owner = "0x00000000000000000000000000000000000000a1" as Address;
    const members = toGroupMembers(picks, {
      chainId: 100,
      owner,
      executor: "0x00000000000000000000000000000000000000e1",
      factory: "0x00000000000000000000000000000000000000f1",
      router: "0x00000000000000000000000000000000000000f2",
      collateral: SDAI,
      sDaiAdapter: null,
      credits: null,
    });
    const shares = splitShares(
      3n * WAD,
      shareRows(picks).map((row) => row.moved),
    );
    const subs = planGroup(members, {
      deposit: WAD,
      depositNative: false,
      collateralIn: WAD,
      collateralBefore: 0n,
      creditsFromEoa: 2n * WAD,
      creditsToSpend: 2n * WAD,
      shares,
      slippage: { tradeBps: 100, creditsBps: 100 },
      startedAt: 0,
    });
    expect(subs.map((sub) => [sub.sessionId, sub.share])).toEqual([
      ["6", shares[0]],
      ["7", shares[1]],
    ]);
    expect(subs.map((sub) => sub.ctx.parentMarket)).toEqual([a.parentMarket, b.parentMarket]);
    expect(subs.map((sub) => [sub.request.deposit, sub.request.creditsFromEoa])).toEqual([
      [WAD, 2n * WAD],
      [0n, 0n],
    ]);
  });
});

describe("why grouped Predict is off", () => {
  it("is on with a wallet, a moved estimate and the indexer caught up", () => {
    expect(blocker()).toBeNull();
  });

  it("greys out while the indexer trails the chain", () => {
    expect(blocker({ indexerBehind: true })).toBe("syncing");
  });

  it("asks to resume a stored run before a new one", () => {
    expect(blocker({ hasStoredRun: true })).toBe("unfinished");
  });

  it("refuses members that do not share one collateral", () => {
    const other = [reads[0]!, read(detail("7", 10, "0x0000000000000000000000000000000000000c01"))];
    expect(blocker({ reads: other, picks: groupPicks(other, estimates) })).toBe("unsupported");
  });

  it("asks for a moved estimate, then a wallet", () => {
    expect(blocker({ picks: groupPicks(reads, {}) })).toBe("no-move");
    expect(blocker({ connected: false })).toBe("disconnected");
  });

  it("says a member failed to load rather than waiting on it", () => {
    const failed = [reads[0], { ...reads[1]!, detail: undefined, failed: true }, reads[2]];
    expect(blocker({ reads: failed, picks: groupPicks(failed, estimates) })).toBe("failed");
  });
});

const progress = (over: Partial<GroupPredictProgress>): GroupPredictProgress => ({
  stage: "idle",
  subRuns: [],
  ...over,
});
const sub = (sessionId: string, state: GroupPredictProgress["subRuns"][number]["state"]) => ({
  sessionId,
  share: WAD,
  state,
  batches: 1,
  batchesDone: state === "settled" ? 1 : 0,
});

describe("the grouped popup's button and lines", () => {
  const act = (over: Partial<Parameters<typeof mainAction>[0]>) =>
    mainAction({ progress: null, ready: true, stored: false, indexerBehind: false, ...over });

  it("starts only once the form is ready and the indexer has caught up", () => {
    expect(act({ ready: false })).toMatchObject({ kind: "start", isDisabled: true });
    expect(act({})).toMatchObject({ kind: "start", isDisabled: false });
    expect(act({ indexerBehind: true })).toMatchObject({ kind: "start", isDisabled: true });
  });

  it("is busy while a sub-run signs or confirms", () => {
    expect(act({ progress: progress({ stage: "signing" }) })).toMatchObject({
      kind: "none",
      busyText: "Confirm in your wallet",
    });
  });

  it("resumes a stored run, confirms moved prices and retries a stopped one, each once the indexer caught up", () => {
    expect(act({ progress: progress({ stage: "review" }), stored: true })).toMatchObject({
      kind: "resume",
      isDisabled: false,
    });
    expect(act({ progress: progress({ stage: "review" }), stored: true, indexerBehind: true }).isDisabled).toBe(true);
    expect(act({ progress: progress({ stage: "moved" }), stored: true }).kind).toBe("confirm");
    const stopped = progress({
      stage: "halted",
      subRuns: [sub("6", "settled"), sub("7", "halted")],
      failure: { reason: "rejected", retryable: true },
      mayRetry: true,
    });
    expect(act({ progress: stopped, stored: true })).toMatchObject({ kind: "retry", isDisabled: false });
    expect(act({ progress: stopped, stored: true, indexerBehind: true }).isDisabled).toBe(true);
  });

  it("goes on from a stored run that stopped before planning, never from the form", () => {
    const changed = progress({
      stage: "halted",
      failure: { reason: "sessions-changed", retryable: true },
      mayRetry: true,
    });
    expect(act({ progress: changed, stored: true })).toMatchObject({ kind: "retry", isDisabled: false });
  });

  it("greys out Try again where the run says retry would do nothing", () => {
    const stuck = progress({
      stage: "halted",
      subRuns: [sub("6", "settled"), sub("7", "halted")],
      failure: { reason: "unlisted", retryable: false },
    });
    expect(act({ progress: stuck, stored: true })).toMatchObject({ kind: "retry", isDisabled: true });
  });

  it("keeps a stored run when the popup closes on a stop, and drops one that stored nothing", () => {
    expect(closeDiscards("halted", true)).toBe(false);
    expect(closeDiscards("halted", false)).toBe(true);
    expect(closeDiscards("review", true)).toBe(false);
  });

  it("starts afresh after a stop that left no record", () => {
    const refused = progress({ stage: "halted", failure: { reason: "balance", retryable: false } });
    expect(act({ progress: refused }).kind).toBe("start");
  });

  it("names each session's row by its title, never its id", () => {
    const steps = groupSteps({
      progress: progress({ stage: "signing", subRuns: [sub("6", "settled"), sub("7", "running")] }),
      titleOf: (id) => `Session ${id}`,
      collateral: { symbol: "sDAI", decimals: 18 },
    });
    expect(steps).toEqual([
      { key: "6", title: "Session 6", subtitle: "1 sDAI · Placed", view: "done" },
      { key: "7", title: "Session 7", subtitle: "1 sDAI · Confirm in your wallet", view: "running" },
    ]);
  });

  it("says a changed session in words, and which session moved", () => {
    expect(groupFailureText("sessions-changed")).toMatch(/changed since this prediction started/);
    expect(groupFailureText("reverted")).not.toMatch(/Settings/);
    expect(groupFailureText("disconnected")).toBe("Your wallet disconnected. Connect it and try again.");
    expect(
      groupStatusLine({
        progress: progress({ stage: "moved", subRuns: [sub("7", "moved")] }),
        titleOf: () => "Documentaries",
      }),
    ).toEqual({ text: "Prices moved in Documentaries.", tone: "warning" });
  });
});

describe("what a finished group run placed", () => {
  const sdai = { symbol: "sDAI", decimals: 18 };

  it("counts only the settled sessions' estimates, and the partly placed and idle ones apart (F30)", () => {
    const picks = groupPicks(reads, estimates)!;
    const placed = placedOf(
      progress({
        stage: "complete",
        subRuns: [
          { ...sub("6", "settled"), share: 2n * WAD },
          { ...sub("7", "partial"), share: 3n * WAD },
          { ...sub("8", "idle"), share: WAD },
        ],
      }),
      picks,
      sdai,
    );

    expect(placed).toMatchObject({ sessions: 2, partial: 1, idle: 1, estimates: 1, amount: 5n * WAD });
  });

  it("names the idle sessions' estimates as left out, and says why they idled and whether funds landed (F26, F27)", () => {
    const picks = groupPicks(reads, estimates)!;
    const placed = placedOf(
      progress({
        stage: "complete",
        subRuns: [
          { ...sub("6", "idle"), idle: "no-route" },
          { ...sub("7", "idle"), idle: "no-route" },
        ],
      }),
      picks,
      sdai,
    );

    expect(placed).toMatchObject({ sessions: 0, idle: 2, estimates: 0, idleReason: "no-route", fundsLanded: false });
    expect(placed.leftOut).toEqual([a.options[0]!.name, b.options[1]!.name, b.options[2]!.name]);
  });

  it("gives the amount the placed sessions split as shown, and none where a credits split is unknown (F17)", () => {
    const picks = groupPicks(reads, estimates)!;
    const done = progress({
      stage: "complete",
      subRuns: [
        { ...sub("6", "settled"), share: 2n * WAD },
        { ...sub("7", "settled"), share: 3n * WAD },
      ],
    });

    expect(placedOf(done, picks, sdai, { "6": 2n * WAD, "7": (5n * WAD) / 2n }).amount).toBe((9n * WAD) / 2n);
    expect(placedOf(done, picks, sdai, { "6": 2n * WAD }).amount).toBeUndefined();
  });
});

describe("the group card's note after a run", () => {
  const base = { sessions: 0, idle: 0, estimates: 0, collateral: { symbol: "sDAI", decimals: 18 } };

  it("says nothing was placed, and why, when every session idled with no funds sent (F27)", () => {
    const note = placedNote({ ...base, idle: 2, idleReason: "no-route", fundsLanded: false });
    expect(note).toBe("Nothing was placed. No trade found for these estimates. Try a larger amount.");
    expect(note).not.toMatch(/trade wallet/);
  });

  it("says where the amount is when nothing was placed after the funds landed", () => {
    expect(placedNote({ ...base, idle: 1, idleReason: "at-estimates", fundsLanded: true })).toBe(
      "Nothing was placed. Prices are already at your estimates. Nothing to trade. The amount is in your trade wallet.",
    );
  });

  it("counts the placed, the partly placed and the idle sessions", () => {
    expect(placedNote({ ...base, sessions: 2, partial: 1, idle: 1 })).toBe(
      "Placed in 2 questions, 1 of them in part. Nothing to trade in 1; its share is in your trade wallet.",
    );
    expect(placedNote({ ...base, sessions: 1 })).toBe("Placed in 1 question.");
  });
});

describe("the plans each session's sub-run is held to (F16, F33)", () => {
  const slippage = { tradeBps: 100, creditsBps: 50 };
  const plan: ShownPlans[string] = { split: 1n, sells: [], merge: 0n, buys: [], from: 1n, to: 2n, feeValue: 0n };
  const quote = (amount: bigint, minted: bigint): CreditsSwapPreview => ({
    amount,
    creditsBps: 50,
    quoted: amount,
    vaultValue: amount,
    floor: amount,
    loss: 0n,
    minted,
  });

  it("cuts credits into the shares in order, as planGroup does", () => {
    expect(shareSlices([3n * WAD, 0n, 2n * WAD], 4n * WAD)).toEqual([
      { share: 3n * WAD, cash: 0n, credits: 3n * WAD },
      { share: 0n, cash: 0n, credits: 0n },
      { share: 2n * WAD, cash: WAD, credits: WAD },
    ]);
  });

  it("splits a slice's cash and what its own credits swap mints, and nothing while that swap is unquoted", () => {
    const slice = { share: 2n * WAD, cash: WAD, credits: WAD };
    expect(sliceSplit(slice, quote(WAD, (4n * WAD) / 5n))).toBe((9n * WAD) / 5n);
    expect(sliceSplit(slice, undefined)).toBeUndefined();
    expect(sliceSplit(slice, quote(2n * WAD, WAD))).toBeUndefined();
    expect(sliceSplit({ share: WAD, cash: WAD, credits: 0n }, undefined)).toBe(WAD);
  });

  it("holds each funded session to the plans and credits swap shown for its slice and slippage", () => {
    const slices = [
      { sessionId: "6", slice: { share: WAD, cash: 0n, credits: WAD } },
      { sessionId: "7", slice: { share: WAD, cash: WAD, credits: 0n } },
      { sessionId: "8", slice: { share: 0n, cash: 0n, credits: 0n } },
    ];
    const held = groupHeldTo(
      slices,
      {
        "6": { slice: slices[0]!.slice, ...slippage, plans: { m6: plan }, credits: quote(WAD, WAD) },
        "7": { slice: slices[1]!.slice, ...slippage, plans: { m7: plan } },
      },
      slippage,
    );

    expect(held).toEqual({
      "6": { plans: { m6: plan }, credits: quote(WAD, WAD) },
      "7": { plans: { m7: plan } },
    });
  });

  it("holds a session priced for another slice or slippage, or not priced, to no plans, so it stops at moved", () => {
    const slice = { share: WAD, cash: WAD, credits: 0n };
    const one = (shown: Parameters<typeof groupHeldTo>[1]) => groupHeldTo([{ sessionId: "7", slice }], shown, slippage);

    expect(one({})).toEqual({ "7": { plans: {} } });
    expect(one({ "7": { slice, ...slippage } })).toEqual({ "7": { plans: {} } });
    expect(
      one({ "7": { slice: { ...slice, share: 2n * WAD, cash: 2n * WAD }, ...slippage, plans: { m7: plan } } }),
    ).toEqual({ "7": { plans: {} } });
    expect(one({ "7": { slice, ...slippage, tradeBps: 300, plans: { m7: plan } } })).toEqual({ "7": { plans: {} } });
  });
});

import { getAddress, type Address } from "viem";
import { describe, expect, it } from "vitest";

import { planGroup, splitShares } from "@/features/predict/flow/group";
import type { GroupPredictProgress } from "@/features/predict/run/groupDriver";
import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { groupBlocker, groupPicks, placedOf, shareRows, toGroupMembers } from "../groupPredict";
import { closeDiscards, groupFailureText, groupStatusLine, groupSteps, mainAction } from "../groupPredictCopy";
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
    // the first sub-run carries the one deposit and the one credits transfer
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
    // recover() stops in replan before any sub-run is listed, as when a member changed
    const changed = progress({
      stage: "halted",
      failure: { reason: "sessions-changed", retryable: true },
      mayRetry: true,
    });
    expect(act({ progress: changed, stored: true })).toMatchObject({ kind: "retry", isDisabled: false });
  });

  it("greys out Try again where the run says retry would do nothing", () => {
    // a halted sub-run whose stop is not retryable and that already signed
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
    expect(
      groupStatusLine({
        progress: progress({ stage: "moved", subRuns: [sub("7", "moved")] }),
        titleOf: () => "Documentaries",
      }),
    ).toEqual({ text: "Prices moved in Documentaries.", tone: "warning" });
  });
});

describe("what a finished group run placed", () => {
  it("counts the placed sessions' estimates and shares, and the idle ones apart", () => {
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
      { symbol: "sDAI", decimals: 18 },
    );

    expect(placed).toEqual({
      sessions: 2,
      idle: 1,
      estimates: 3,
      amount: 5n * WAD,
      collateral: { symbol: "sDAI", decimals: 18 },
    });
  });
});

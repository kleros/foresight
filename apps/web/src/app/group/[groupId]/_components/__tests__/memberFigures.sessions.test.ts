// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { RealisedPnlInput } from "@/features/resolution/utils/realisedPnl";
import type { SessionLedger } from "@/features/sessions/api/getSessionLedger";
import type { SessionPool, SessionStats } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import type { ParentResolution } from "@/types/sessionResolution";

import { figuresKey, groupTotals, memberFigures, type MemberFigures, type MemberReads } from "../memberFigures";
import { settlementOf } from "../settlement";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

const WAD = 10n ** 18n;
const OPEN: ParentResolution = { resolved: false };
const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n],
  payoutDenominator: 1n,
};

const session = { ...groupSession("41", 2), collateralSymbol: "sDAI" };
const option = session.options[0]!;
const pool = (side: "UP" | "DOWN", underlyingPerOutcome: bigint | null): SessionPool => ({
  id: `0x${side === "UP" ? "a" : "b"}${"0".repeat(39)}`,
  market: option.market.toLowerCase() as SessionPool["market"],
  side,
  outcomeToken: (side === "UP" ? option.upToken : option.downToken)!,
  underlyingToken: option.underlyingToken!,
  underlyingPerOutcome,
  volumeUnderlying: 0n,
  volumeOutcome: 0n,
});
const STATS: SessionStats = {
  traders: 1,
  volumeUnderlying: 6n * WAD,
  volumeOutcome: 2n * WAD,
  pools: [pool("UP", WAD / 2n)],
};
const EMPTY_LEDGER: SessionLedger = { splitCost: 0n, balances: {} };

const ok = <T>(data: T) => ({ data, isError: false });
const pending = { data: undefined, isError: false };

const reads = (overrides: Partial<MemberReads> = {}): MemberReads => ({
  session,
  stats: ok(STATS),
  parent: OPEN,
  connected: true,
  ledger: ok(EMPTY_LEDGER),
  settlement: pending,
  ...overrides,
});

/** Two options and INVALID; option 0 won and has no child to wait on. */
const settled = (overrides: Partial<RealisedPnlInput> = {}): RealisedPnlInput => ({
  account: "0xw",
  resolution: { parent: RESOLVED, children: {} },
  splits: [{ transactionHash: "0xs", amount: 10n * WAD }],
  holdings: { parent: [10n * WAD, 10n * WAD, 10n * WAD], children: {} },
  redeems: [],
  ...overrides,
});

describe("memberFigures, the market part", () => {
  it("reads the session's volume and notional in its own underlying", () => {
    expect(memberFigures(reads()).market).toEqual({ volume: 6n * WAD, notional: 2n * WAD });
  });

  it("is failed on a failed stats refetch, though the query keeps its older data", () => {
    expect(memberFigures(reads({ stats: { data: STATS, isError: true } })).market).toBe("failed");
  });
});

describe("memberFigures, the visitor part of an open member", () => {
  it("is none for a visitor not connected, without reading anything else", () => {
    expect(memberFigures(reads({ connected: false, parent: undefined, ledger: pending })).visitor).toBe("none");
  });

  it("waits for the parent's read, and fails with it", () => {
    expect(memberFigures(reads({ parent: undefined })).visitor).toBe("unread");
    expect(memberFigures(reads({ parent: new Error("rpc") })).visitor).toBe("failed");
  });

  it("is none where the wallet put nothing in and holds nothing", () => {
    expect(memberFigures(reads()).visitor).toBe("none");
  });

  it("counts held tokens though the wallet's cost came to zero", () => {
    const ledger = { splitCost: 0n, balances: { [option.upToken!.toLowerCase()]: 4n * WAD } };

    expect(memberFigures(reads({ ledger: ok(ledger) })).visitor).toEqual({
      cost: 0n,
      positions: 2n * WAD,
      pnl: 2n * WAD,
      partial: false,
    });
  });

  it("is failed on a failed ledger refetch, though the query keeps its older data", () => {
    const ledger = { splitCost: WAD, balances: {} };

    expect(memberFigures(reads({ ledger: { data: ledger, isError: true } })).visitor).toBe("failed");
    expect(memberFigures(reads({ ledger: pending })).visitor).toBe("unread");
  });

  it("is failed where the stats it values the holdings at failed", () => {
    const ledger = ok({ splitCost: WAD, balances: {} });

    expect(memberFigures(reads({ ledger, stats: { data: STATS, isError: true } })).visitor).toBe("failed");
  });
});

describe("memberFigures, the visitor part of a resolved member", () => {
  const resolved = (input: RealisedPnlInput) =>
    memberFigures(reads({ parent: RESOLVED, settlement: ok(settlementOf(input)) }));

  it("values what the held tokens pay, in the member's underlying", () => {
    expect(resolved(settled()).visitor).toEqual({ cost: 20n * WAD, positions: 20n * WAD, pnl: 0n, partial: false });
  });

  it("moves a redeemed payout out of positions and leaves P&L as it was", () => {
    const redeemed = settled({
      holdings: { parent: [0n, 10n * WAD, 10n * WAD], children: {} },
      redeems: [
        { account: "0xw", childMarket_id: null, parentOutcomeIndex: 0n, payout: 10n * WAD, transactionHash: "0xr" },
      ],
    });

    const before = resolved(settled()).visitor;
    const after = resolved(redeemed).visitor;
    expect(after).toMatchObject({ positions: 0n, cost: 20n * WAD });
    expect(typeof after === "object" && typeof before === "object" && after.pnl === before.pnl).toBe(true);
  });

  it("counts a member paid out at no cost", () => {
    expect(resolved(settled({ splits: [] })).visitor).toMatchObject({ cost: 0n, pnl: 20n * WAD });
  });

  it("is none where the wallet paid nothing and holds nothing", () => {
    expect(resolved(settled({ splits: [], holdings: { parent: [0n, 0n, 0n], children: {} } })).visitor).toBe("none");
  });

  it("marks the figures partial while a winning option waits for its own market", () => {
    const waiting = settled({
      resolution: {
        parent: RESOLVED,
        children: { 0: { deployed: true, market: option.market, resolved: false } },
      },
      holdings: { parent: [0n, 0n, 0n], children: { 0: [WAD, 0n, 0n] } },
    });

    expect(resolved(waiting).visitor).toMatchObject({ partial: true });
  });

  it("keeps zero-cost waiting holdings in the group's partial totals", () => {
    const waiting = settled({
      splits: [],
      resolution: {
        parent: RESOLVED,
        children: { 0: { deployed: true, market: option.market, resolved: false } },
      },
      holdings: { parent: [0n, 0n, 0n], children: { 0: [WAD, 0n, 0n] } },
    });
    const figures = resolved(waiting);

    expect(figures.visitor).toEqual({ cost: 0n, positions: 0n, pnl: 0n, partial: true });
    expect(groupTotals([figures]).visitor).toMatchObject({ state: "read", partial: true });
    expect(groupTotals([resolved(settled()), figures]).visitor).toEqual({
      state: "read",
      partial: true,
      amounts: { cost: 10, positions: 10, pnl: 0, volume: 0, notional: 0 },
    });
  });

  it("is failed on a failed settlement refetch, and unread before it answers", () => {
    const data = settlementOf(settled());

    expect(memberFigures(reads({ parent: RESOLVED, settlement: { data, isError: true } })).visitor).toBe("failed");
    expect(memberFigures(reads({ parent: RESOLVED })).visitor).toBe("unread");
  });
});

describe("groupTotals", () => {
  const member = (id: string, outcomeCount: number, amount: bigint, partial = false): MemberFigures => ({
    session: groupSession(id, outcomeCount),
    symbol: "sDAI",
    market: { volume: amount, notional: amount },
    visitor: { cost: amount, positions: amount, pnl: amount, partial },
  });

  it("adds each member at its own outcome count: 55 sDAI for 100 underlying across 5 / 10 / 4", () => {
    const totals = groupTotals([member("1", 5, 100n * WAD), member("2", 10, 100n * WAD), member("3", 4, 100n * WAD)]);

    expect(totals.market).toMatchObject({ state: "read" });
    expect(totals.visitor).toMatchObject({ state: "read", partial: false });
    if (totals.market.state !== "read" || totals.visitor.state !== "read") throw new Error("unread");
    expect(totals.market.amounts.volume).toBeCloseTo(55, 9);
    expect(totals.visitor.amounts.pnl).toBeCloseTo(55, 9);
  });

  it("waits while any member is unread, and fails where any member failed", () => {
    expect(groupTotals([member("1", 5, WAD), undefined])).toMatchObject({
      market: { state: "unread" },
      visitor: { state: "unread" },
    });
    expect(groupTotals([member("1", 5, WAD), "failed", undefined])).toMatchObject({
      market: { state: "failed" },
      visitor: { state: "failed" },
    });
    expect(groupTotals([{ ...member("1", 5, WAD), visitor: "failed" }]).visitor).toEqual({ state: "failed" });
  });

  it("is none where the visitor has no figures in any member, and sums only the members they traded in", () => {
    const none = { ...member("1", 5, WAD), visitor: "none" as const };

    expect(groupTotals([none]).visitor).toEqual({ state: "none" });
    const totals = groupTotals([none, member("2", 4, 8n * WAD, true)]);
    expect(totals.visitor).toMatchObject({ state: "read", partial: true });
    if (totals.visitor.state === "read") expect(totals.visitor.amounts.cost).toBeCloseTo(2, 9);
  });
});

describe("figuresKey", () => {
  it("changes when a figure changes and its kind does not", () => {
    const one = memberFigures(reads({ ledger: ok({ splitCost: WAD, balances: {} }) }));
    const two = memberFigures(reads({ ledger: ok({ splitCost: 2n * WAD, balances: {} }) }));

    expect(typeof one.visitor).toBe("object");
    expect(figuresKey(two)).not.toBe(figuresKey(one));
    expect(figuresKey(memberFigures(reads({ ledger: ok({ splitCost: WAD, balances: {} }) })))).toBe(figuresKey(one));
  });

  it("changes with the outcome count the figures convert at", () => {
    const figures = memberFigures(reads());

    expect(figuresKey({ ...figures, session: groupSession("41", 3) })).not.toBe(figuresKey(figures));
  });

  it("changes when only the market figures change", () => {
    const figures = memberFigures(reads());

    expect(figuresKey({ ...figures, market: { volume: 7n * WAD, notional: 2n * WAD } })).not.toBe(figuresKey(figures));
    expect(figuresKey({ ...figures, market: "failed" })).not.toBe(figuresKey(figures));
  });

  it("changes when only the symbol changes", () => {
    const figures = memberFigures(reads());

    expect(figuresKey({ ...figures, symbol: "WXDAI" })).not.toBe(figuresKey(figures));
  });
});

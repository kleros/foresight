import { describe, expect, it, vi } from "vitest";

import type { RealisedPortfolio } from "@/features/resolution/api/getRealisedPnl";
import type { SessionLedger } from "@/features/sessions/api/getSessionLedger";
import type { SessionStats } from "@/features/sessions/types";

import type { ParentResolution } from "@/types/sessionResolution";

import { memberFigures, type VisitorReads } from "../memberFigures";
import { holding, memberDetail, stats, WAD } from "./support/groupPage";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/features/sessions/api/getSession", () => ({ useSession: vi.fn() }));

const detail = memberDetail("61", 2);
const WALLET = "0x00000000000000000000000000000000000000c2";
const LEDGER = holding(detail, 8n * WAD, 9n * WAD);
const OPEN = { cost: 8n * WAD, positions: 9n * WAD, pnl: WAD, partial: false };

const portfolio: RealisedPortfolio = {
  pnl: {
    options: {
      0: { status: "settled", cost: 2n * WAD, payout: 3n * WAD, pnl: WAD },
      1: { status: "settled", cost: 2n * WAD, payout: 0n, pnl: -2n * WAD },
    },
    session: { cost: 4n * WAD, payout: 3n * WAD, pnl: -WAD, waiting: [] },
  },
  positions: 3n * WAD,
};

const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n],
  payoutDenominator: 1n,
};

interface Case {
  name: string;
  connected?: boolean;
  wallet?: VisitorReads["wallet"];
  ledger?: { data: SessionLedger | undefined; isError: boolean };
  stats?: { data: SessionStats | undefined; isError: boolean };
  parent?: ParentResolution | Error | undefined;
  portfolio?: RealisedPortfolio;
  visitor: ReturnType<typeof memberFigures>["visitor"];
}

const cases: Case[] = [
  { name: "an open member, every read answered", visitor: OPEN },
  {
    name: "no connected account, whatever the ledger",
    connected: false,
    ledger: { data: undefined, isError: true },
    visitor: "none",
  },
  { name: "a trade wallet still unread", wallet: { data: undefined, isError: false }, visitor: "unread" },
  { name: "a trade wallet read that failed", wallet: { data: undefined, isError: true }, visitor: "failed" },
  { name: "no trade wallet deployed", wallet: { data: null, isError: false }, visitor: "none" },
  { name: "a ledger still unread", ledger: { data: undefined, isError: false }, visitor: "unread" },
  { name: "a ledger read that failed", ledger: { data: undefined, isError: true }, visitor: "failed" },
  {
    name: "a ledger refetch that failed hides its cached data",
    ledger: { data: LEDGER, isError: true },
    visitor: "failed",
  },
  {
    name: "a ledger with no cost and no holdings",
    ledger: { data: { splitCost: 0n, balances: { "0xaa": 0n } }, isError: false },
    visitor: "none",
  },
  {
    name: "a ledger with no cost that still holds tokens",
    ledger: {
      data: { splitCost: 0n, balances: { ...holding(detail, 0n, 9n * WAD).balances, "0xaa": 0n } },
      isError: false,
    },
    visitor: { cost: 0n, positions: 9n * WAD, pnl: 9n * WAD, partial: false },
  },
  {
    name: "a ledger with a cost and no holdings left",
    ledger: { data: holding(detail, 8n * WAD, 0n), isError: false },
    visitor: { cost: 8n * WAD, positions: 0n, pnl: -8n * WAD, partial: false },
  },
  { name: "pools still unread", stats: { data: undefined, isError: false }, visitor: "unread" },
  { name: "a pools read that failed", stats: { data: undefined, isError: true }, visitor: "failed" },
  {
    name: "a pools refetch that failed hides its cached data",
    stats: { data: stats(WAD), isError: true },
    visitor: "failed",
  },
  { name: "a parent read still unread", parent: undefined, visitor: "unread" },
  { name: "a parent read that failed", parent: new Error("RPC unavailable"), visitor: "failed" },
  {
    name: "a resolved member reads its realised portfolio, not the ledger",
    parent: RESOLVED,
    ledger: { data: undefined, isError: true },
    visitor: { cost: 8n * WAD, positions: 6n * WAD, pnl: -2n * WAD, partial: false },
  },
  {
    name: "a resolved member paid a payout on no cost",
    parent: RESOLVED,
    portfolio: {
      pnl: {
        options: {
          0: { status: "settled", cost: 0n, payout: 3n * WAD, pnl: 3n * WAD },
          1: { status: "settled", cost: 0n, payout: 0n, pnl: 0n },
        },
        session: { cost: 0n, payout: 3n * WAD, pnl: 3n * WAD, waiting: [] },
      },
      positions: 0n,
    },
    visitor: { cost: 0n, positions: 0n, pnl: 6n * WAD, partial: false },
  },
  {
    name: "a resolved member with no cost and no payout",
    parent: RESOLVED,
    portfolio: {
      pnl: {
        options: { 0: { status: "settled", cost: 0n, payout: 0n, pnl: 0n } },
        session: { cost: 0n, payout: 0n, pnl: 0n, waiting: [] },
      },
      positions: 0n,
    },
    visitor: "none",
  },
];

describe("a member's visitor figures, by the state of each read", () => {
  it.each(cases)("$name", (each) => {
    const figures = memberFigures(
      detail,
      "stats" in each ? each.stats! : { data: stats(WAD), isError: false },
      {
        connected: each.connected ?? true,
        wallet: each.wallet ?? { data: WALLET, isError: false },
        ledger: each.ledger ?? { data: LEDGER, isError: false },
      },
      {
        parent: "parent" in each ? each.parent : { resolved: false },
        portfolio: { data: each.portfolio ?? portfolio, isError: false },
      },
    );
    expect(figures.visitor).toEqual(each.visitor);
  });

  it("marks a member's market figures failed where a stats refetch failed, though the query kept its data", () => {
    const figures = memberFigures(
      detail,
      { data: stats(WAD), isError: true },
      { connected: false, wallet: { data: WALLET, isError: false }, ledger: { data: LEDGER, isError: false } },
      { parent: { resolved: false }, portfolio: { data: portfolio, isError: false } },
    );
    expect(figures.market).toBe("failed");
  });
});

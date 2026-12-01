import { parseEther } from "viem";
import { describe, expect, it } from "vitest";

import type { GroupTradeKeysQuery, GroupTradeRowsQuery } from "@/lib/graphql/generated/graphql";

import { pageGroupKeys, toGroupTrades } from "../toGroupTrades";
import { FIRST_PAGE, TRADE_PAGE } from "../toSessionTrades";
import { optionCost } from "../tradeDetail";

const wei = (amount: string) => parseEther(amount).toString();
const TRADER = "0x777777777777777777777777777777777777a001";
const OWNER = "0x777777777777777777777777777777777777b001";
const MARKET_1 = "0x00000000000000000000000000000000000c0001";
const MARKET_1B = "0x00000000000000000000000000000000000c0002";
const MARKET_2 = "0x00000000000000000000000000000000000c0003";

type Entry = GroupTradeKeysQuery["GroupPrediction"][number];
type PredictionRow = GroupTradeRowsQuery["Prediction"][number];

const entry = (id: string, block: number, txs: string[]): Entry => ({
  id,
  blockNumber: String(block),
  timestamp: String(1_700_000_000 + block),
  executor_id: TRADER,
  executor: { owner: OWNER },
  transactionHashes: txs,
});

/** An outright UP buy that paid `paid` for 10 UP. */
const bought = (entryId: string, tx: string, session: string, market: string, paid: string): PredictionRow => ({
  groupPrediction_id: entryId,
  transactionHash: tx,
  blockNumber: "100",
  timestamp: "1700000100",
  childMarket_id: market,
  childMarket: { session_id: session, downToken: `${market}-down`, upToken: `${market}-up` },
  executor_id: TRADER,
  executor: { owner: OWNER },
  downDelta: "0",
  upDelta: wei("10"),
  downBalance: "0",
  upBalance: wei("10"),
  downSwapUnderlying: "0",
  downSwapTokens: "0",
  upSwapUnderlying: `-${wei(paid)}`,
  upSwapTokens: wei("10"),
  downAvgPrice: null,
  upAvgPrice: null,
  downPriceBefore: null,
  downPriceAfter: null,
  upPriceBefore: wei("0.4"),
  upPriceAfter: wei("0.5"),
});

const rows = (
  prediction: PredictionRow[],
  external: GroupTradeRowsQuery["externalSwaps"] = [],
): GroupTradeRowsQuery => ({
  Prediction: prediction,
  predictionSwaps: [],
  externalSwaps: external,
  Transfer: [],
});

describe("toGroupTrades", () => {
  it("makes one trade per entry with one question per session, each holding only its own options", () => {
    const keys = [{ kind: "group" as const, entry: entry("g-1", 100, ["0xa1", "0xa2"]) }];
    const [trade] = toGroupTrades(
      keys,
      rows([
        bought("g-1", "0xa1", "1", MARKET_1, "4"),
        bought("g-1", "0xa1", "1", MARKET_1B, "3"),
        bought("g-1", "0xa2", "2", MARKET_2, "5"),
      ]),
    );

    expect(trade?.kind).toBe("group");
    if (trade?.kind !== "group") return;
    expect(trade.owner).toBe(OWNER);
    expect(trade.questions.map((question) => [question.session, question.trade.transactionHash])).toEqual([
      ["1", "0xa1"],
      ["2", "0xa2"],
    ]);
    expect(trade.questions[0]!.trade.options.map((option) => option.childMarket)).toEqual([MARKET_1, MARKET_1B]);
    // each question's cost is the sum over its own rows, nothing more
    expect(trade.questions.map((question) => question.trade.cost)).toEqual([parseEther("7"), parseEther("5")]);
    for (const question of trade.questions) {
      expect(question.trade.cost).toBe(question.trade.options.reduce((sum, option) => sum + optionCost(option), 0n));
    }
  });

  it("leaves out rows of other entries and drops an entry whose rows did not come back", () => {
    const keys = [
      { kind: "group" as const, entry: entry("g-1", 100, ["0xa1"]) },
      { kind: "group" as const, entry: entry("g-2", 90, ["0xb1"]) },
    ];
    const trades = toGroupTrades(keys, rows([bought("g-1", "0xa1", "1", MARKET_1, "4")]));

    expect(trades.map((trade) => trade.id)).toEqual(["g-1"]);
  });

  it("keeps an external transaction as one trade", () => {
    const trades = toGroupTrades(
      [{ kind: "external", transactionHash: "0xe1" }],
      rows(
        [],
        [
          {
            transactionHash: "0xe1",
            blockNumber: "95",
            timestamp: "1700000095",
            sender: "0x51D0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABEEF",
            childMarket_id: MARKET_1,
            outcomeAmount: `-${wei("10")}`,
            underlyingAmount: wei("4"),
            pool: { outcomeIndex: 1 },
          },
          {
            transactionHash: "0xe1",
            blockNumber: "95",
            timestamp: "1700000095",
            sender: "0x51D0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABEEF",
            childMarket_id: MARKET_2,
            outcomeAmount: wei("5"),
            underlyingAmount: `-${wei("2")}`,
            pool: { outcomeIndex: 0 },
          },
        ],
      ),
    );

    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ kind: "external", sender: "0x51d0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabeef" });
    if (trades[0]?.kind !== "external") return;
    expect(trades[0].legs.map((leg) => [leg.childMarket, leg.side, leg.bought])).toEqual([
      [MARKET_1, "UP", true],
      [MARKET_2, "DOWN", false],
    ]);
  });
});

describe("pageGroupKeys", () => {
  const swapKey = (block: number, hash: string) => ({ blockNumber: String(block), transactionHash: hash });

  it("merges entries and external transactions newest first, an entry before an external in the same block", () => {
    const { page, next } = pageGroupKeys(
      {
        GroupPrediction: [entry("g-2", 120, ["0x2"]), entry("g-1", 100, ["0x1"])],
        Swap: [swapKey(110, "0xe2"), swapKey(100, "0xe1")],
      },
      FIRST_PAGE,
    );

    expect(page.map((key) => (key.kind === "group" ? key.entry.id : key.transactionHash))).toEqual([
      "g-2",
      "0xe2",
      "g-1",
      "0xe1",
    ]);
    expect(next).toBeNull();
  });

  it("stops at a page and moves each cursor past what it showed", () => {
    const entries = Array.from({ length: TRADE_PAGE + 1 }, (_, n) => entry(`g-${n}`, 1_000 - n, [`0x${n}`]));
    const { page, next } = pageGroupKeys({ GroupPrediction: entries, Swap: [swapKey(1, "0xe1")] }, FIRST_PAGE);

    expect(page).toHaveLength(TRADE_PAGE);
    expect(next).toEqual({ predictions: TRADE_PAGE, externals: 0 });
  });
});

import { createTestIndexer } from "envio";
import { getAddress } from "viem";
import { describe, it } from "vitest";

import { joins } from "../../src/utils/groupPrediction";
import {
  BLOCK,
  EXECUTOR,
  executorDeployed,
  indexEvents,
  OTHER_EXECUTOR,
  OTHER_OWNER,
  OWNER,
  POOL,
  transfer,
} from "../support/harness";

type TestIndexer = ReturnType<typeof createTestIndexer>;

// the test indexer matches a registered executor by its checksummed address
const SECOND_EXECUTOR = getAddress(OTHER_EXECUTOR);

const GROUP = "0x0000000000000000000000000000000000000d00-oscars";
const OTHER_GROUP = "0x0000000000000000000000000000000000000d00-emmys";

/** Child markets by question: session 1 has two, so one batch can trade both. */
const MARKETS = {
  q1: {
    id: "0x0000000000000000000000000000000000001c01",
    session: "1",
    up: "0x0000000000000000000000000000000000001a01",
  },
  q1b: {
    id: "0x0000000000000000000000000000000000001c02",
    session: "1",
    up: "0x0000000000000000000000000000000000001a02",
  },
  q2: {
    id: "0x0000000000000000000000000000000000001c03",
    session: "2",
    up: "0x0000000000000000000000000000000000001a03",
  },
  q4: {
    id: "0x0000000000000000000000000000000000001c06",
    session: "5",
    up: "0x0000000000000000000000000000000000001a06",
  },
  q3: {
    id: "0x0000000000000000000000000000000000001c04",
    session: "3",
    up: "0x0000000000000000000000000000000000001a04",
  },
  loose: {
    id: "0x0000000000000000000000000000000000001c05",
    session: "4",
    up: "0x0000000000000000000000000000000000001a05",
  },
} as const;

const GROUP_OF: Record<string, string | undefined> = {
  "1": GROUP,
  "2": GROUP,
  "3": OTHER_GROUP,
  "4": undefined,
  "5": GROUP,
};

const seed = async (indexer: TestIndexer) => {
  for (const id of [GROUP, OTHER_GROUP]) {
    await indexer.SessionGroup.set({
      id,
      deployer: "0x0000000000000000000000000000000000000d00",
      key: id.split("-")[1]!,
      title: id,
      count: 2,
      found: 2,
      chainId: 31337,
      factory: "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512",
      collateralToken: "0x000000000000000000000000000000000000ada1",
    });
  }
  for (const [id, group] of Object.entries(GROUP_OF)) {
    await indexer.Session.set({
      id,
      sessionId: BigInt(id),
      deployer: "0x0000000000000000000000000000000000000d00",
      parentMarket: `0x${id.padStart(40, "b")}`,
      outcomeCount: 2n,
      deployedChildCount: 2n,
      openedAt: BigInt(BLOCK),
      completedAt: BigInt(BLOCK),
      marketName: `Question ${id}`,
      outcomes: ["A", "B"],
      outcomeTokens: [],
      invalidToken: undefined,
      collateralToken: "0x000000000000000000000000000000000000ada1",
      collateralDecimals: 18,
      collateralSymbol: "sDAI",
      openingTime: undefined,
      chainId: 31337,
      factory: "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512",
      metadataUri: `ipfs://${id}`,
      metadataResolved: true,
      metadataAttempts: 1,
      metadataRetryAt: undefined,
      group_id: group,
      groupIndex: group === undefined ? undefined : Number(id),
      groupStatus: group === undefined ? undefined : "member",
      title: undefined,
      description: undefined,
      heroImage: undefined,
      icon: undefined,
      itemName: undefined,
      itemNamePlural: undefined,
      blocks: [],
      keyword: "",
      transactionHash: "0x",
    });
  }
  for (const market of Object.values(MARKETS)) {
    const underlying = `0x${market.session.padStart(40, "5")}`;
    await indexer.ChildMarket.set({
      id: market.id,
      session_id: market.session,
      parentOutcomeIndex: 0n,
      parentOutcome: "A",
      deployedAt: BigInt(BLOCK),
      marketName: "Box office [USD millions]",
      lowerBound: 0n,
      upperBound: 100n,
      displayName: undefined,
      color: undefined,
      blocks: [],
      downToken: `${market.id}-down`,
      upToken: market.up,
      invalidToken: `${market.id}-invalid`,
      underlyingToken: underlying,
      keyword: "",
      transactionHash: "0x",
    });
    await indexer.Token.set({ id: market.up, childMarket_id: market.id, outcomeIndex: 1, decimals: 18, symbol: "UP" });
  }
};

/** The executor buying 10 UP of `market` in transaction `hash` at `block`. */
const bought = (market: keyof typeof MARKETS, hash: string, block: number, executor: `0x${string}` = EXECUTOR) => ({
  ...transfer(MARKETS[market].up, POOL, executor, 10n, block),
  transaction: { hash },
});

const run = async (events: ReturnType<typeof bought>[]) => {
  const indexer = createTestIndexer();
  await seed(indexer);
  await indexEvents(indexer, [
    executorDeployed(OWNER, EXECUTOR),
    executorDeployed(OTHER_OWNER, SECOND_EXECUTOR),
    ...events,
  ]);
  const entries = await indexer.GroupPrediction.getAll();
  const predictions = await indexer.Prediction.getAll();
  // each entry's transactions, and the entry each prediction row points at, by first transaction
  const byHash = new Map(entries.map((entry) => [entry.id, entry.transactionHashes]));
  return {
    entries: entries
      .map((entry) => ({
        group: entry.group_id,
        executor: entry.executor_id,
        sessions: entry.sessions,
        txs: entry.transactionHashes,
        blocks: [entry.blockNumber, entry.lastBlock],
      }))
      .sort((a, b) => Number(a.blocks[0]! - b.blocks[0]!) || a.executor.localeCompare(b.executor)),
    rowEntry: (hash: string, market: keyof typeof MARKETS) => {
      const row = predictions.find(
        (each) => each.transactionHash === hash && each.childMarket_id === MARKETS[market].id,
      );
      return row?.groupPrediction_id === undefined ? undefined : byHash.get(row.groupPrediction_id);
    },
  };
};

describe("group predictions", () => {
  it("joins the issue's example into three entries", async (t) => {
    const { entries } = await run([
      bought("q1", "0xa1", BLOCK + 100),
      bought("q2", "0xa2", BLOCK + 103),
      bought("q1", "0xa3", BLOCK + 104),
      bought("q2", "0xa4", BLOCK + 120),
    ]);

    t.expect(entries).toEqual([
      { group: GROUP, executor: EXECUTOR, sessions: ["1", "2"], txs: ["0xa1", "0xa2"], blocks: [1100n, 1103n] },
      { group: GROUP, executor: EXECUTOR, sessions: ["1"], txs: ["0xa3"], blocks: [1104n, 1104n] },
      { group: GROUP, executor: EXECUTOR, sessions: ["2"], txs: ["0xa4"], blocks: [1120n, 1120n] },
    ]);
  });

  it("joins a transaction 5 blocks after the last one and not one 6 after", async (t) => {
    const { entries } = await run([
      bought("q1", "0xb1", BLOCK + 10),
      bought("q2", "0xb2", BLOCK + 15),
      bought("q1", "0xc1", BLOCK + 30),
      bought("q2", "0xc2", BLOCK + 36),
    ]);

    t.expect(entries.map((entry) => entry.txs)).toEqual([["0xb1", "0xb2"], ["0xc1"], ["0xc2"]]);
  });

  it("measures the gap from the last joined transaction, not the first", async (t) => {
    const { entries } = await run([
      bought("q1", "0xd1", BLOCK + 10),
      bought("q2", "0xd2", BLOCK + 14),
      bought("q4", "0xd3", BLOCK + 19),
    ]);

    t.expect(entries).toEqual([
      {
        group: GROUP,
        executor: EXECUTOR,
        sessions: ["1", "2", "5"],
        txs: ["0xd1", "0xd2", "0xd3"],
        blocks: [1010n, 1019n],
      },
    ]);
  });

  it("keeps a batch over two of a question's child markets in one entry", async (t) => {
    const { entries, rowEntry } = await run([
      bought("q1", "0xe1", BLOCK + 10),
      bought("q1b", "0xe1", BLOCK + 10),
      bought("q2", "0xe2", BLOCK + 11),
    ]);

    t.expect(entries.map((entry) => entry.txs)).toEqual([["0xe1", "0xe2"]]);
    t.expect(rowEntry("0xe1", "q1b")).toEqual(["0xe1", "0xe2"]);
    t.expect(rowEntry("0xe2", "q2")).toEqual(["0xe1", "0xe2"]);
  });

  it("keeps trade wallets and groups apart and leaves an ungrouped session out", async (t) => {
    const { entries, rowEntry } = await run([
      bought("q1", "0xf1", BLOCK + 10),
      bought("q2", "0xf2", BLOCK + 11, SECOND_EXECUTOR),
      bought("q3", "0xf3", BLOCK + 12),
      bought("loose", "0xf4", BLOCK + 13),
    ]);

    t.expect(entries.map((entry) => [entry.group, entry.executor, entry.txs])).toEqual([
      [GROUP, EXECUTOR, ["0xf1"]],
      [GROUP, OTHER_EXECUTOR, ["0xf2"]],
      [OTHER_GROUP, EXECUTOR, ["0xf3"]],
    ]);
    t.expect(rowEntry("0xf4", "loose")).toBeUndefined();
  });
});

describe("joins", () => {
  const entry = { lastBlock: 100n, sessions: ["1"], transactionHashes: ["0x1"] };
  const tx = (hash: string, blockNumber: bigint, session: string) => ({ hash, blockNumber, timestamp: 0n, session });

  it("starts a new entry for a question the entry holds, unless the transaction is one it holds", (t) => {
    t.expect(joins(entry, tx("0x2", 101n, "1"))).toBe(false);
    t.expect(joins(entry, tx("0x1", 100n, "1"))).toBe(true);
    t.expect(joins(entry, tx("0x2", 105n, "2"))).toBe(true);
    t.expect(joins(entry, tx("0x2", 106n, "2"))).toBe(false);
    t.expect(joins(undefined, tx("0x2", 100n, "2"))).toBe(false);
  });
});

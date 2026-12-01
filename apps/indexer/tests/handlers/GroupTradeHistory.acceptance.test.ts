import { createTestIndexer } from "envio";
import { getAddress } from "viem";
import { describe, it } from "vitest";

import { BLOCK, EXECUTOR, executorDeployed, indexEvents, OTHER_EXECUTOR, OTHER_OWNER, OWNER, POOL, transfer } from "../support/harness";

type TestIndexer = ReturnType<typeof createTestIndexer>;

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
  return entries
    .map((entry) => ({
      group: entry.group_id,
      executor: entry.executor_id,
      sessions: entry.sessions,
      txs: entry.transactionHashes,
      first: entry.blockNumber,
    }))
    .sort((a, b) => Number(a.first - b.first));
};

describe("group trade history acceptance", () => {
  // the harness sets each block's timestamp to its number, so block offsets are seconds
  it("A1 joins a wallet's group transactions within 900 s of the entry's first, on questions it does not hold yet", async (t) => {
    // W trades question 1 at t and question 2 at t+120: one entry with both; question 1 again at t+121: a new entry
    const example = await run([
      bought("q1", "0x01", BLOCK + 100),
      bought("q2", "0x02", BLOCK + 220),
      bought("q1", "0x03", BLOCK + 221),
    ]);
    t.expect(example).toEqual([
      { group: GROUP, executor: EXECUTOR, sessions: ["1", "2"], txs: ["0x01", "0x02"], first: BigInt(BLOCK + 100) },
      { group: GROUP, executor: EXECUTOR, sessions: ["1"], txs: ["0x03"], first: BigInt(BLOCK + 221) },
    ]);

    // 900 s after the entry's first joins; 901 s after starts a new entry
    const edge = await run([
      bought("q1", "0x11", BLOCK + 10),
      bought("q2", "0x12", BLOCK + 910),
      bought("q1", "0x13", BLOCK + 3000),
      bought("q2", "0x14", BLOCK + 3901),
    ]);
    t.expect(edge.map((entry) => entry.txs)).toEqual([["0x11", "0x12"], ["0x13"], ["0x14"]]);

    // the window runs from the entry's first transaction, not its latest
    const fromFirst = await run([
      bought("q1", "0x21", BLOCK + 10),
      bought("q2", "0x22", BLOCK + 600),
      bought("q4", "0x23", BLOCK + 911),
    ]);
    t.expect(fromFirst.map((entry) => entry.txs)).toEqual([["0x21", "0x22"], ["0x23"]]);

    // another trade wallet's transaction in the window does not join W's entry
    const twoWallets = await run([
      bought("q1", "0x31", BLOCK + 10),
      bought("q2", "0x32", BLOCK + 20, SECOND_EXECUTOR),
    ]);
    t.expect(twoWallets.map((entry) => [entry.executor, entry.txs])).toEqual([
      [EXECUTOR, ["0x31"]],
      [OTHER_EXECUTOR, ["0x32"]],
    ]);
  });
});

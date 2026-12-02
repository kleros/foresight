import { createTestIndexer } from "envio";
import { createServer, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import { getAddress } from "viem";
import { afterAll, beforeAll, describe, it } from "vitest";

import { EXAMPLE_METADATA } from "@foresight/session-metadata";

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

// envio checksums a registered contract's address (default address_format), so its events must use that form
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
  it("joins a question traded again within the window into the same entry", async (t) => {
    const { entries } = await run([
      bought("q1", "0xa1", BLOCK + 100),
      bought("q2", "0xa2", BLOCK + 220),
      bought("q1", "0xa3", BLOCK + 221),
      bought("q2", "0xa4", BLOCK + 1300),
    ]);

    t.expect(entries).toEqual([
      { group: GROUP, executor: EXECUTOR, sessions: ["1", "2"], txs: ["0xa1", "0xa2", "0xa3"], blocks: [1100n, 1221n] },
      { group: GROUP, executor: EXECUTOR, sessions: ["2"], txs: ["0xa4"], blocks: [2300n, 2300n] },
    ]);
  });

  it("keeps a question sent in two batches in one entry with the questions after it", async (t) => {
    const { entries, rowEntry } = await run([
      bought("q1", "0x91", BLOCK + 10),
      bought("q1b", "0x92", BLOCK + 20),
      bought("q1", "0x92", BLOCK + 20),
      bought("q2", "0x93", BLOCK + 30),
    ]);

    t.expect(entries).toEqual([
      { group: GROUP, executor: EXECUTOR, sessions: ["1", "2"], txs: ["0x91", "0x92", "0x93"], blocks: [1010n, 1030n] },
    ]);
    t.expect(rowEntry("0x92", "q1")).toEqual(["0x91", "0x92", "0x93"]);
    t.expect(rowEntry("0x93", "q2")).toEqual(["0x91", "0x92", "0x93"]);
  });

  it("joins a transaction 900 seconds after the entry's first and not one 901 after", async (t) => {
    const { entries } = await run([
      bought("q1", "0xb1", BLOCK + 10),
      bought("q2", "0xb2", BLOCK + 910),
      bought("q1", "0xc1", BLOCK + 2000),
      bought("q2", "0xc2", BLOCK + 2901),
    ]);

    t.expect(entries.map((entry) => entry.txs)).toEqual([["0xb1", "0xb2"], ["0xc1"], ["0xc2"]]);
  });

  it("measures the window from the entry's first transaction, not its last", async (t) => {
    const { entries } = await run([
      bought("q1", "0xd1", BLOCK + 10),
      bought("q2", "0xd2", BLOCK + 500),
      bought("q4", "0xd3", BLOCK + 911),
    ]);

    t.expect(entries.map((entry) => entry.txs)).toEqual([["0xd1", "0xd2"], ["0xd3"]]);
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

describe("a session that joins its group after its trades", () => {
  let server: Server;

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.method === "GET") {
        const document = request.url?.endsWith("/late")
          ? { ...EXAMPLE_METADATA, group: { key: "oscars", title: GROUP, index: 2, count: 3 } }
          : EXAMPLE_METADATA;
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(document));
        return;
      }
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const payload = JSON.parse(body) as { id: number; method: string } | { id: number; method: string }[];
        const answer = ({ id, method }: { id: number; method: string }) =>
          method === "eth_call"
            ? { jsonrpc: "2.0", id, error: { code: 3, message: "execution reverted", data: "0x" } }
            : { jsonrpc: "2.0", id, result: "0x7a69" };
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(Array.isArray(payload) ? payload.map(answer) : answer(payload)));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    process.env.ENVIO_LOCALHOST_RPC_URL = `http://127.0.0.1:${port}`;
    process.env.ENVIO_IPFS_GATEWAY = `http://127.0.0.1:${port}/ipfs`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  /** Another session's deploy at `block`, which runs the due metadata retries first. */
  const deployed = (block: number) => ({
    contract: "SessionFactory" as const,
    event: "ParentMarketDeployed" as const,
    block: { number: block, timestamp: block },
    params: {
      sessionId: 9n,
      deployer: getAddress("0x0000000000000000000000000000000000000d00"),
      parentMarket: getAddress("0x000000000000000000000000000000000000b009"),
      outcomeCount: 2n,
      metadataUri: "ipfs://plain",
    },
  });

  const beforeJoin = [
    executorDeployed(OWNER, EXECUTOR),
    bought("q1", "0xa1", BLOCK + 10),
    bought("q2", "0xa1", BLOCK + 10),
    bought("q2", "0xa2", BLOCK + 20),
    bought("q2", "0xb1", BLOCK + 1500),
    bought("q1", "0xc1", BLOCK + 1600),
  ];
  const fromJoin = [deployed(BLOCK + 2000), bought("q2", "0xd1", BLOCK + 2100)];

  type Simulated = (typeof beforeJoin)[number] | (typeof fromJoin)[number];

  /** Session 2 pending until its metadata retry at the deploy at BLOCK + 2000, with `batches` processed in turn. */
  const index = async (batches: Simulated[][], { late = true } = {}) => {
    const indexer = createTestIndexer();
    await seed(indexer);
    if (late) {
      const pending = await indexer.Session.getOrThrow("2");
      await indexer.Session.set({
        ...pending,
        metadataUri: "ipfs://late",
        metadataResolved: false,
        metadataRetryAt: BigInt(BLOCK + 1900),
        group_id: undefined,
        groupIndex: undefined,
        groupStatus: "pending",
      });
    }
    for (const simulate of batches) await indexer.process({ chains: { 31337: { simulate } } });
    return indexer;
  };

  const joinLate = async (batches: Simulated[][]) => {
    const indexer = await index(batches);
    const entries = (await indexer.GroupPrediction.getAll()).sort((a, b) => Number(a.timestamp - b.timestamp));
    return {
      group: (await indexer.Session.getOrThrow("2")).group_id,
      entries: entries.map((entry) => [entry.sessions, entry.transactionHashes, entry.lastBlock]),
      unjoined: (await indexer.Prediction.getAll()).filter((row) => row.groupPrediction_id === undefined),
    };
  };

  /** Every entry, cursor and row link the indexer holds, with the rows whose entry is gone. */
  const stored = async (indexer: TestIndexer) => {
    const entries = await indexer.GroupPrediction.getAll();
    const ids = new Set(entries.map((entry) => entry.id));
    const rows = await indexer.Prediction.getAll();
    const sorted = <T>(list: T[]) => list.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return {
      entries: sorted(
        entries.map((entry) => ({
          id: entry.id,
          sessions: entry.sessions,
          txs: entry.transactionHashes,
          blocks: [String(entry.blockNumber), String(entry.lastBlock), String(entry.timestamp)],
        })),
      ),
      cursors: sorted((await indexer.GroupPredictionCursor.getAll()).map((cursor) => [cursor.id, cursor.current_id])),
      rows: sorted(rows.map((row) => [row.id, row.groupPrediction_id])),
      dangling: rows.filter((row) => row.groupPrediction_id !== undefined && !ids.has(row.groupPrediction_id)),
    };
  };

  const inOrder = [
    [["1", "2"], ["0xa1", "0xa2"], BigInt(BLOCK + 20)],
    [["2", "1"], ["0xb1", "0xc1", "0xd1"], BigInt(BLOCK + 2100)],
  ];

  it("a session that joins its group late gives the same entries as one that was a member from the start", async (t) => {
    const member = await stored(await index([[...beforeJoin, ...fromJoin]], { late: false }));
    t.expect(member.dangling).toEqual([]);
    t.expect(await stored(await index([beforeJoin, fromJoin]))).toEqual(member);
    t.expect(await stored(await index([[...beforeJoin, ...fromJoin]]))).toEqual(member);
  });

  it("re-cuts an entry a late row starts before, as a member from the start would", async (t) => {
    const before = [
      executorDeployed(OWNER, EXECUTOR),
      bought("q2", "0x01", BLOCK + 1000),
      bought("q1", "0x02", BLOCK + 1500),
      bought("q1", "0x03", BLOCK + 2300),
    ];
    const after = [deployed(BLOCK + 2400), bought("q1", "0x04", BLOCK + 2500)];

    const member = await stored(await index([[...before, ...after]], { late: false }));
    t.expect(member.entries.map((entry) => entry.txs)).toEqual([
      ["0x01", "0x02"],
      ["0x03", "0x04"],
    ]);
    t.expect(await stored(await index([before, after]))).toEqual(member);
  });

  it("re-cuts every trade wallet's entries in one late join, as membership from the start would", async (t) => {
    const before = [
      executorDeployed(OWNER, EXECUTOR),
      executorDeployed(OTHER_OWNER, SECOND_EXECUTOR),
      bought("q2", "0x11", BLOCK + 1000),
      bought("q1", "0x12", BLOCK + 1500),
      bought("q1", "0x13", BLOCK + 2300),
      bought("q2", "0x21", BLOCK + 1100, SECOND_EXECUTOR),
      bought("q1", "0x22", BLOCK + 1200, SECOND_EXECUTOR),
      bought("q2", "0x23", BLOCK + 2200, SECOND_EXECUTOR),
    ];
    const after = [deployed(BLOCK + 2400), bought("q1", "0x24", BLOCK + 2500, SECOND_EXECUTOR)];

    const member = await stored(await index([[...before, ...after]], { late: false }));
    t.expect(member.entries.map((entry) => entry.txs)).toEqual([
      ["0x11", "0x12"],
      ["0x13"],
      ["0x21", "0x22"],
      ["0x23", "0x24"],
    ]);
    t.expect(await stored(await index([before, after]))).toEqual(member);
  });

  it("keeps another trade wallet's entry that the late rows do not touch", async (t) => {
    const before = [
      executorDeployed(OWNER, EXECUTOR),
      executorDeployed(OTHER_OWNER, SECOND_EXECUTOR),
      bought("q1", "0x31", BLOCK + 10, SECOND_EXECUTOR),
      bought("q2", "0x11", BLOCK + 1000),
      bought("q1", "0x12", BLOCK + 1500),
      bought("q2", "0x21", BLOCK + 1100, SECOND_EXECUTOR),
      bought("q1", "0x22", BLOCK + 1200, SECOND_EXECUTOR),
    ];
    const after = [deployed(BLOCK + 2400), bought("q1", "0x24", BLOCK + 2500, SECOND_EXECUTOR)];

    const member = await stored(await index([[...before, ...after]], { late: false }));
    t.expect(member.entries.map((entry) => entry.txs)).toEqual([
      ["0x11", "0x12"],
      ["0x21", "0x22"],
      ["0x24"],
      ["0x31"],
    ]);
    const late = await stored(await index([before, after]));
    t.expect(late.dangling).toEqual([]);
    t.expect(late).toEqual(member);
  });

  it("joins its earlier rows into the wallet's entries as live indexing would have, oldest first", async (t) => {
    const beforeOnly = await joinLate([beforeJoin]);
    t.expect(beforeOnly.entries.map(([, txs]) => txs)).toEqual([["0xa1"], ["0xc1"]]);

    const { group, entries, unjoined } = await joinLate([beforeJoin, fromJoin]);
    t.expect(group).toBe(GROUP);
    t.expect(entries).toEqual(inOrder);
    t.expect(unjoined).toEqual([]);
  });

  it("joins them alike when the trades and the join come in one batch", async (t) => {
    const { group, entries, unjoined } = await joinLate([[...beforeJoin, ...fromJoin]]);
    t.expect(group).toBe(GROUP);
    t.expect(entries).toEqual(inOrder);
    t.expect(unjoined).toEqual([]);
  });
});

describe("joins", () => {
  const entry = { timestamp: 100n, sessions: ["1"], transactionHashes: ["0x1"] };
  const tx = (hash: string, timestamp: bigint, session: string) => ({ hash, blockNumber: 0n, timestamp, session });

  it("joins any transaction within 900 seconds of the entry's first, on a held question or not", (t) => {
    t.expect(joins(entry, tx("0x2", 101n, "1"))).toBe(true);
    t.expect(joins(entry, tx("0x1", 100n, "1"))).toBe(true);
    t.expect(joins(entry, tx("0x2", 1000n, "2"))).toBe(true);
    t.expect(joins(entry, tx("0x2", 1001n, "1"))).toBe(false);
    t.expect(joins(entry, tx("0x2", 1001n, "2"))).toBe(false);
    t.expect(joins(undefined, tx("0x2", 100n, "2"))).toBe(false);
  });
});

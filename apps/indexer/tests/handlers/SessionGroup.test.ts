import { createTestIndexer } from "envio";
import { createServer, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import { decodeFunctionData, encodeFunctionResult, getAddress, type Address, type Hex } from "viem";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { EXAMPLE_METADATA } from "@foresight/session-metadata";

import { abi as erc20Abi } from "../../abis/Erc20";
import { abi as seerMarketAbi } from "../../abis/SeerMarket";
import { abi as seerMarketFactoryAbi } from "../../abis/SeerMarketFactory";
import { abi as sessionFactoryViewsAbi } from "../../abis/SessionFactoryViews";
import { BLOCK } from "../support/harness";

type TestIndexer = ReturnType<typeof createTestIndexer>;

/** The entity and Session fields this issue adds; read through a cast so the file compiles before codegen has them. */
type GroupRow = {
  id: string;
  deployer: string;
  key: string;
  title: string;
  count: number | bigint;
  found: number | bigint;
};
type GroupedSession = {
  id: string;
  group_id?: string;
  groupIndex?: number | bigint;
  groupStatus?: string;
};

const readableAbi = [...seerMarketAbi, ...erc20Abi, ...seerMarketFactoryAbi, ...sessionFactoryViewsAbi];

const SEER_FACTORY = "0x00000000000000000000000000000000000005ee";
const COLLATERAL = "0x000000000000000000000000000000000000c011";
const OTHER_COLLATERAL = "0x000000000000000000000000000000000000c022";

const DEPLOYER = "0x0000000000000000000000000000000000000de9" as const;
const OTHER_DEPLOYER = "0x0000000000000000000000000000000000000dea" as const;

const DEVCON_PARENTS = [
  "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c",
  "0xad66d2f7df4a6c6f2057c8eee61d620ec4387a44",
  "0x2156d7c5ff280c87f0c9690c0f20a9a8f984a9e9",
] as const;

const parentOf = (sessionId: bigint): Address => `0x${(0xa000n + sessionId).toString(16).padStart(40, "0")}`;
const childOf = (sessionId: bigint, outcome: number): Address =>
  `0x${(0xc0000n + sessionId * 16n + BigInt(outcome)).toString(16).padStart(40, "0")}`;

let collateral = COLLATERAL;

/** Every market answers alike; only the factory's collateral varies, per test. */
const reads: Record<string, unknown> = {
  seerMarketFactory: SEER_FACTORY,
  decimals: 18,
  symbol: "sDAI",
  marketName: "Which events get rated?",
};

const ethCall = (params: [{ to: string; data: Hex }]) => {
  const { functionName } = decodeFunctionData({ abi: readableAbi, data: params[0].data });
  const result = functionName === "collateralToken" ? collateral : reads[functionName];
  if (result === undefined) throw new Error(`no value for ${functionName}`);

  return encodeFunctionResult({ abi: readableAbi, functionName, result } as never);
};

type RpcCall = { id: number; method: string; params: never };

const answer = (call: RpcCall) => {
  try {
    return { jsonrpc: "2.0", id: call.id, result: call.method === "eth_call" ? ethCall(call.params) : "0x7a69" };
  } catch (error) {
    return { jsonrpc: "2.0", id: call.id, error: { code: 3, message: "execution reverted", data: String(error) } };
  }
};

/**
 * What the gateway serves per path, called with the request count for that path. A 200 with an
 * invalid document fails the fetch without falling through to the public gateways.
 */
const documents = new Map<string, (request: number) => unknown>();
const requests = new Map<string, number>();
const UNUSABLE = { schemaVersion: 1 };

let server: Server;

beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.method === "GET") {
      const path = request.url?.replace("/ipfs/", "") ?? "";
      const serve = documents.get(path);
      if (!serve) {
        response.writeHead(404).end();

        return;
      }
      const count = (requests.get(path) ?? 0) + 1;
      requests.set(path, count);
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(serve(count)));

      return;
    }

    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const payload = JSON.parse(body) as RpcCall | RpcCall[];
      const calls = Array.isArray(payload) ? payload : [payload];
      const answers = calls.map(answer);

      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(Array.isArray(payload) ? answers : answers[0]));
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

beforeEach(() => {
  collateral = COLLATERAL;
  documents.clear();
  requests.clear();
});

type Group = { key: string; title: string; index: number; count: number };

const groupDocument = (group: Group) => ({ ...EXAMPLE_METADATA, group });

/** Serves `document` at a path of its own and returns the uri a session would carry. */
const serve = (name: string, document: (request: number) => unknown) => {
  documents.set(name, document);

  return `ipfs://${name}`;
};

const parentDeployed = (
  block: number,
  sessionId: bigint,
  metadataUri: string,
  deployer: Address = DEPLOYER,
  parentMarket: Address = parentOf(sessionId),
) => ({
  contract: "SessionFactory" as const,
  event: "ParentMarketDeployed" as const,
  block: { number: block, timestamp: block },
  params: {
    sessionId,
    deployer: getAddress(deployer),
    parentMarket: getAddress(parentMarket),
    outcomeCount: 2n,
    metadataUri,
  },
});

const childDeployed = (block: number, sessionId: bigint, outcome: number) => ({
  contract: "SessionFactory" as const,
  event: "ChildMarketDeployed" as const,
  block: { number: block, timestamp: block },
  params: {
    sessionId,
    parentOutcomeIndex: BigInt(outcome),
    childMarket: getAddress(childOf(sessionId, outcome)),
    parentMarket: getAddress(parentOf(sessionId)),
  },
});

type Simulated = ReturnType<typeof parentDeployed> | ReturnType<typeof childDeployed>;

const indexEvents = (indexer: TestIndexer, simulate: Simulated[]) =>
  indexer.process({ chains: { 31337: { simulate } } });

/** A grouped session, deployed by `deployer`, serving its own document. */
const member = (block: number, sessionId: bigint, group: Group, deployer: Address = DEPLOYER) =>
  parentDeployed(
    block,
    sessionId,
    serve(`group-${deployer}-${group.key}-${sessionId}`, () => groupDocument(group)),
    deployer,
  );

const groupsOf = async (indexer: TestIndexer): Promise<GroupRow[]> => {
  const store = (indexer as unknown as { SessionGroup?: { getAll: () => Promise<GroupRow[]> } }).SessionGroup;
  expect(store, "the SessionGroup entity").toBeDefined();

  return store ? store.getAll() : [];
};

const groupOf = async (indexer: TestIndexer, deployer: string, key: string): Promise<GroupRow> => {
  const matches = (await groupsOf(indexer)).filter((row) => row.deployer === deployer && row.key === key);
  expect(matches, `one group for ${deployer} ${key}`).toHaveLength(1);

  return matches[0]!;
};

const sessionOf = async (indexer: TestIndexer, id: bigint) =>
  (await indexer.Session.getOrThrow(id.toString())) as unknown as GroupedSession;

describe("session groups from metadata", () => {
  it("links matching members to one group, keyed by deployer and key", async (t) => {
    const indexer = createTestIndexer();
    const group = { key: "k7Qz3vXp", title: "Devcon-like week", index: 0, count: 2 };

    await indexEvents(indexer, [member(BLOCK, 0n, group), member(BLOCK + 1, 1n, { ...group, index: 1 })]);

    const row = await groupOf(indexer, DEPLOYER, group.key);
    t.expect(row.title).toBe(group.title);
    t.expect(Number(row.count)).toBe(2);
    t.expect(Number(row.found)).toBe(2);

    for (const [id, index] of [
      [0n, 0],
      [1n, 1],
    ] as const) {
      const session = await sessionOf(indexer, id);
      t.expect(session.group_id, `session ${id}`).toBe(row.id);
      t.expect(Number(session.groupIndex), `session ${id}`).toBe(index);
      t.expect(session.groupStatus, `session ${id}`).toBe("member");
    }
  });

  it("leaves a session without a group field out of every group", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [
      parentDeployed(
        BLOCK,
        0n,
        serve("plain-0", () => EXAMPLE_METADATA),
      ),
      member(BLOCK + 1, 1n, { key: "k7Qz3vXp", title: "A pair", index: 0, count: 2 }),
    ]);

    t.expect((await sessionOf(indexer, 0n)).group_id).toBeUndefined();
    t.expect(await groupsOf(indexer)).toHaveLength(1);
  });

  it("makes a separate group for another deployer's session with the same key", async (t) => {
    const indexer = createTestIndexer();
    const group = { key: "shared-key", title: "Same key", index: 0, count: 2 };

    await indexEvents(indexer, [member(BLOCK, 0n, group), member(BLOCK + 1, 1n, group, OTHER_DEPLOYER)]);

    const mine = await groupOf(indexer, DEPLOYER, group.key);
    const theirs = await groupOf(indexer, OTHER_DEPLOYER, group.key);
    t.expect(mine.id).not.toBe(theirs.id);
    t.expect(Number(mine.found)).toBe(1);
    t.expect(Number(theirs.found)).toBe(1);

    const [first, second] = [await sessionOf(indexer, 0n), await sessionOf(indexer, 1n)];
    t.expect(first.group_id).toBe(mine.id);
    t.expect(second.group_id).toBe(theirs.id);
    // index 0 in both is no conflict, since they are different groups
    t.expect(first.groupStatus).toBe("member");
    t.expect(second.groupStatus).toBe("member");
  });

  it("refuses a member whose collateral differs from the group's", async (t) => {
    const indexer = createTestIndexer();
    const group = { key: "k7Qz3vXp", title: "Mixed collateral", index: 0, count: 2 };

    await indexEvents(indexer, [member(BLOCK, 0n, group)]);
    collateral = OTHER_COLLATERAL;
    await indexEvents(indexer, [member(BLOCK + 1, 1n, { ...group, index: 1 })]);

    const intruder = await sessionOf(indexer, 1n);
    t.expect(intruder.groupStatus).toBe("refused");

    const row = await groupOf(indexer, DEPLOYER, group.key);
    t.expect(intruder.group_id).not.toBe(row.id);
    t.expect(Number(row.found)).toBe(1);

    const original = await sessionOf(indexer, 0n);
    t.expect(original.group_id).toBe(row.id);
    t.expect(original.groupStatus).toBe("member");
  });

  it("marks both members claiming the same index as conflicting, and leaves the others alone", async (t) => {
    const indexer = createTestIndexer();
    const group = { key: "k7Qz3vXp", title: "Repeated index", index: 0, count: 3 };

    await indexEvents(indexer, [
      member(BLOCK, 0n, group),
      member(BLOCK + 1, 1n, { ...group, index: 1 }),
      member(BLOCK + 2, 2n, { ...group, index: 1 }),
    ]);

    t.expect((await sessionOf(indexer, 0n)).groupStatus).toBe("member");
    t.expect((await sessionOf(indexer, 1n)).groupStatus).toBe("conflicting");
    t.expect((await sessionOf(indexer, 2n)).groupStatus).toBe("conflicting");
  });

  it("marks a repeated index as conflicting even when the claims arrive in separate batches", async (t) => {
    const indexer = createTestIndexer();
    const group = { key: "k7Qz3vXp", title: "Repeated index", index: 2, count: 3 };

    await indexEvents(indexer, [member(BLOCK, 0n, group)]);
    t.expect((await sessionOf(indexer, 0n)).groupStatus).toBe("member");

    await indexEvents(indexer, [member(BLOCK + 1, 1n, group)]);

    t.expect((await sessionOf(indexer, 0n)).groupStatus).toBe("conflicting");
    t.expect((await sessionOf(indexer, 1n)).groupStatus).toBe("conflicting");
  });
});

describe("a group's count", () => {
  it("is information only: the group reports the members found against it", async (t) => {
    const cases = [
      { count: 3, indices: [0, 1] },
      { count: 2, indices: [0, 1, 2] },
      { count: 1, indices: [0] },
    ];

    for (const { count, indices } of cases) {
      const indexer = createTestIndexer();
      const group = { key: `count-${count}`, title: "Counted", index: 0, count };

      await indexEvents(
        indexer,
        indices.map((index) => member(BLOCK + index, BigInt(index), { ...group, index })),
      );

      const row = await groupOf(indexer, DEPLOYER, group.key);
      t.expect(Number(row.count), `count ${count}`).toBe(count);
      t.expect(Number(row.found), `count ${count}`).toBe(indices.length);

      for (const index of indices) {
        const session = await sessionOf(indexer, BigInt(index));
        t.expect(session.group_id, `count ${count}, index ${index}`).toBe(row.id);
        t.expect(session.groupStatus, `count ${count}, index ${index}`).toBe("member");
      }
    }
  });
});

describe("a member whose metadata is unresolved", () => {
  const group = { key: "k7Qz3vXp", title: "Late document", index: 1, count: 2 };

  it("shows as pending, then joins its group once a refetch succeeds", async (t) => {
    const indexer = createTestIndexer();
    let available = false;
    const uri = serve("late-1", () => (available ? groupDocument(group) : UNUSABLE));

    await indexEvents(indexer, [member(BLOCK, 0n, { ...group, index: 0 }), parentDeployed(BLOCK, 1n, uri)]);

    const pending = await sessionOf(indexer, 1n);
    t.expect(pending.groupStatus).toBe("pending");
    t.expect((await indexer.Session.getOrThrow("1")).metadataResolved).toBe(false);

    available = true;
    await indexEvents(indexer, [
      childDeployed(BLOCK + 10_000, 1n, 0),
      childDeployed(BLOCK + 1_000_000, 1n, 1),
      parentDeployed(
        BLOCK + 1_000_001,
        9n,
        serve("plain-9", () => EXAMPLE_METADATA),
      ),
    ]);

    const resolved = await indexer.Session.getOrThrow("1");
    t.expect(resolved.metadataResolved).toBe(true);
    t.expect(resolved.title).toBe(EXAMPLE_METADATA.session.title);

    const row = await groupOf(indexer, DEPLOYER, group.key);
    const joined = await sessionOf(indexer, 1n);
    t.expect(joined.group_id).toBe(row.id);
    t.expect(Number(joined.groupIndex)).toBe(1);
    t.expect(joined.groupStatus).toBe("member");
    t.expect(Number(row.found)).toBe(2);
  });

  it("refetches past the cached empty result within one batch", async (t) => {
    const indexer = createTestIndexer();
    // only the first request fails; the effect caches that null for the rest of the batch
    const uri = serve("late-2", (request) => (request === 1 ? UNUSABLE : groupDocument(group)));

    await indexEvents(indexer, [
      member(BLOCK, 0n, { ...group, index: 0 }),
      parentDeployed(BLOCK, 1n, uri),
      childDeployed(BLOCK + 10_000, 1n, 0),
      childDeployed(BLOCK + 1_000_000, 1n, 1),
      parentDeployed(
        BLOCK + 1_000_001,
        9n,
        serve("plain-9", () => EXAMPLE_METADATA),
      ),
    ]);

    t.expect(requests.get("late-2")).toBeGreaterThan(1);
    t.expect((await indexer.Session.getOrThrow("1")).metadataResolved).toBe(true);

    const joined = await sessionOf(indexer, 1n);
    t.expect(joined.group_id).toBe((await groupOf(indexer, DEPLOYER, group.key)).id);
    t.expect(joined.groupStatus).toBe("member");
  });

  it("stays pending, and out of the group's members, while its document never resolves", async (t) => {
    const indexer = createTestIndexer();
    const uri = serve("never", () => UNUSABLE);

    await indexEvents(indexer, [member(BLOCK, 0n, { ...group, index: 0 }), parentDeployed(BLOCK, 1n, uri)]);
    await indexEvents(indexer, [childDeployed(BLOCK + 10_000, 1n, 0), childDeployed(BLOCK + 1_000_000, 1n, 1)]);

    const stuck = await sessionOf(indexer, 1n);
    t.expect(stuck.groupStatus).toBe("pending");
    t.expect(stuck.group_id).toBeUndefined();

    const row = await groupOf(indexer, DEPLOYER, group.key);
    t.expect(Number(row.found)).toBe(1);
    t.expect(Number(row.count)).toBe(2);
  });
});

describe("the curated Devcon table", () => {
  it("groups sessions 13, 14 and 15 by their parents, in that order, though their metadata has no group", async (t) => {
    const indexer = createTestIndexer();
    const uri = serve("devcon", () => EXAMPLE_METADATA);

    await indexEvents(indexer, [
      parentDeployed(BLOCK, 13n, uri, DEPLOYER, DEVCON_PARENTS[0]),
      parentDeployed(BLOCK + 1, 14n, uri, DEPLOYER, DEVCON_PARENTS[1]),
      parentDeployed(BLOCK + 2, 15n, uri, DEPLOYER, DEVCON_PARENTS[2]),
      // not in the table
      parentDeployed(BLOCK + 3, 16n, uri),
    ]);

    const sessions = [await sessionOf(indexer, 13n), await sessionOf(indexer, 14n), await sessionOf(indexer, 15n)];
    const groupId = sessions[0]!.group_id;
    t.expect(groupId).toBeDefined();

    for (const session of sessions) {
      t.expect(session.group_id, `session ${session.id}`).toBe(groupId);
      t.expect(session.groupStatus, `session ${session.id}`).toBe("member");
    }
    const indices = sessions.map((session) => Number(session.groupIndex));
    t.expect(new Set(indices).size).toBe(3);
    t.expect([...indices].sort((a, b) => a - b)).toEqual(indices);

    const row = (await groupsOf(indexer)).find((candidate) => candidate.id === groupId);
    t.expect(row).toBeDefined();
    t.expect(Number(row?.found)).toBe(3);
    t.expect(Number(row?.count)).toBe(3);

    t.expect((await sessionOf(indexer, 16n)).group_id).toBeUndefined();
  });
});

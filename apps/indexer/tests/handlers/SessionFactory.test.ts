import { createTestIndexer, type Session } from "envio";
import { createServer, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import { decodeFunctionData, encodeFunctionResult, getAddress, type Address, type Hex } from "viem";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { EXAMPLE_METADATA, EXAMPLE_METADATA_CID, EXAMPLE_METADATA_URI } from "@foresight/session-metadata";

import { abi as erc20Abi } from "../../abis/Erc20";
import { abi as seerMarketAbi } from "../../abis/SeerMarket";
import { abi as seerMarketFactoryAbi } from "../../abis/SeerMarketFactory";
import { abi as sessionFactoryViewsAbi } from "../../abis/SessionFactoryViews";
import { CONDITIONAL_ROUTER } from "../../src/utils/routers";
import { BLOCK, EXECUTOR, executorDeployed, transfer } from "../support/harness";
import { hashOf, resolved, tx } from "../support/ledger";

const readableAbi = [...seerMarketAbi, ...erc20Abi, ...seerMarketFactoryAbi, ...sessionFactoryViewsAbi];

const [FIRST_CHILD, SECOND_CHILD] = [EXAMPLE_METADATA.children[0]!, EXAMPLE_METADATA.children[1]!];

const MARKET_NAME = "Which director for Dune: Part Three?";
const OUTCOMES = ["Villeneuve", "Gerwig"];
const CHILD_MARKET_NAME = "Opening weekend [USD millions]";
const LOWER_BOUND = 10_000_000n;
const UPPER_BOUND = 500_000_000n;

const CHILD_0_DOWN = "0x0000000000000000000000000000000000000d00" as const;
const CHILD_0_UP = "0x0000000000000000000000000000000000000d01" as const;
const CHILD_1_DOWN = "0x0000000000000000000000000000000000000d10" as const;
const CHILD_1_UP = "0x0000000000000000000000000000000000000d11" as const;

/** The configured SessionFactory address in config.localhost.yaml, which simulated events carry. */
const SESSION_FACTORY = "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512" as const;
const SEER_FACTORY = "0x00000000000000000000000000000000000005ee" as const;
const COLLATERAL = "0x000000000000000000000000000000000000c011" as const;

const PARENT_MARKET = "0x0000000000000000000000000000000000000ace" as const;
const PARENT_INVALID = "0x00000000000000000000000000000000000000a0" as const;
const PARENT_OUTCOME_0 = "0x00000000000000000000000000000000000000a1" as const;
const PARENT_OUTCOME_1 = "0x00000000000000000000000000000000000000a2" as const;
const CHILD_MARKET_0 = "0x0000000000000000000000000000000000000c00" as const;
const CHILD_MARKET_1 = "0x0000000000000000000000000000000000000c01" as const;
const CHILD_0_INVALID = "0x0000000000000000000000000000000000000d10" as const;
const CHILD_1_INVALID = "0x0000000000000000000000000000000000000d11" as const;
const DEPLOYER = "0x0000000000000000000000000000000000000de9" as const;

const ESCAPING_METADATA_URI = "ipfs://../../admin/purge";

/** `wrappedOutcome` and `parentWrappedOutcome` both answer (token, data). */
const wrapped = (token: string) => [token, "0x"];

const childReads = (down: string, up: string, underlying: string, invalid: string) => ({
  marketName: CHILD_MARKET_NAME,
  lowerBound: LOWER_BOUND,
  upperBound: UPPER_BOUND,
  wrappedOutcome: [wrapped(down), wrapped(up), wrapped(invalid)],
  parentWrappedOutcome: wrapped(underlying),
});

const marketReads: Record<string, Record<string, unknown>> = {
  [SESSION_FACTORY]: { seerMarketFactory: SEER_FACTORY },
  [SEER_FACTORY]: { collateralToken: COLLATERAL },
  [COLLATERAL]: { decimals: 18, symbol: "sDAI" },
  [PARENT_MARKET]: {
    marketName: MARKET_NAME,
    outcomes: OUTCOMES,
    wrappedOutcome: [wrapped(PARENT_OUTCOME_0), wrapped(PARENT_OUTCOME_1), wrapped(PARENT_INVALID)],
  },
  // a child on outcome i prices against the parent's wrapped outcome i
  [CHILD_MARKET_0]: childReads(CHILD_0_DOWN, CHILD_0_UP, PARENT_OUTCOME_0, CHILD_0_INVALID),
  [CHILD_MARKET_1]: childReads(CHILD_1_DOWN, CHILD_1_UP, PARENT_OUTCOME_1, CHILD_1_INVALID),
  [CHILD_0_DOWN]: { decimals: 18, symbol: "DUNE0-DOWN" },
  [CHILD_0_UP]: { decimals: 18, symbol: "DUNE0-UP" },
  [PARENT_OUTCOME_0]: { decimals: 18, symbol: "VILLENEUVE" },
};

const ethCall = (params: [{ to: string; data: Hex }]) => {
  const { to, data } = params[0];
  const { functionName, args } = decodeFunctionData({ abi: readableAbi, data });
  const reads = marketReads[to.toLowerCase()] ?? {};

  const indexed = (key: "outcomes" | "wrappedOutcome") => (reads[key] as unknown[] | undefined)?.[Number(args?.[0])];

  const result =
    functionName === "outcomes" || functionName === "wrappedOutcome" ? indexed(functionName) : reads[functionName];

  // an address we know nothing about behaves like a market that is not there
  if (result === undefined) throw new Error(`no value for ${functionName} on ${to}`);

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

/** Documents served by path besides the example, called with the request count for that path. */
const served = new Map<string, (request: number) => unknown>();
const requests = new Map<string, number>();
/** Markets whose `marketName` read fails at the transport, as a busy node times out. */
const unreachable = new Set<string>();
/** A 200 the parser refuses, so the fetch fails without falling through to the public gateways. */
const UNUSABLE = { schemaVersion: 1 };

let server: Server;

// creates a server to mock the ENVIO RPC URL AND IPFS GATEWAY
beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.method === "GET") {
      const cid = request.url?.replace("/ipfs/", "") ?? "";
      const serve = served.get(cid);
      if (serve) {
        const count = (requests.get(cid) ?? 0) + 1;
        requests.set(cid, count);
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(serve(count)));

        return;
      }
      if (cid !== EXAMPLE_METADATA_CID) {
        response.writeHead(404).end();

        return;
      }

      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(EXAMPLE_METADATA));

      return;
    }

    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      // the client batches, so a body is either one call or an array of them - and a
      // batched request must come back as an array or viem cannot match up the ids
      const payload = JSON.parse(body) as RpcCall | RpcCall[];
      const calls = Array.isArray(payload) ? payload : [payload];
      const failing = (call: RpcCall) => {
        const [request] = (call.params as [{ to?: string; data?: Hex }] | undefined) ?? [];
        if (!request?.to || !request.data || !unreachable.has(request.to.toLowerCase())) return false;
        return decodeFunctionData({ abi: readableAbi, data: request.data }).functionName === "marketName";
      };
      if (calls.some(failing)) {
        response.writeHead(503).end();

        return;
      }
      const answers = calls.map(answer);

      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(Array.isArray(payload) ? answers : answers[0]));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const { port } = server.address() as AddressInfo;
  process.env.ENVIO_LOCALHOST_RPC_URL = `http://127.0.0.1:${port}`;
  // tried first, so every document these tests use resolves here and the public
  // fallbacks are never reached
  process.env.ENVIO_IPFS_GATEWAY = `http://127.0.0.1:${port}/ipfs`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const parentDeployed = (
  block: number,
  metadataUri = EXAMPLE_METADATA_URI,
  sessionId = 0n,
  parentMarket: Address = PARENT_MARKET,
) => ({
  contract: "SessionFactory" as const,
  event: "ParentMarketDeployed" as const,
  block: { number: block, timestamp: block },
  params: {
    sessionId,
    deployer: getAddress(DEPLOYER),
    parentMarket: getAddress(parentMarket),
    outcomeCount: BigInt(OUTCOMES.length),
    metadataUri,
  },
});

const childDeployed = (block: number, outcomeIndex: number, childMarket: Address, sessionId = 0n) => ({
  contract: "SessionFactory" as const,
  event: "ChildMarketDeployed" as const,
  block: { number: block, timestamp: block },
  params: {
    sessionId,
    parentOutcomeIndex: BigInt(outcomeIndex),
    childMarket: getAddress(childMarket),
    parentMarket: getAddress(PARENT_MARKET),
  },
});

type Simulated = ReturnType<typeof parentDeployed> | ReturnType<typeof childDeployed>;

const indexEvents = (indexer: ReturnType<typeof createTestIndexer>, simulate: Simulated[]) =>
  indexer.process({ chains: { 31337: { simulate } } });

describe("SessionFactory indexing", () => {
  it("indexes an atomic deploy as a completed session, joined to its document", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [
      parentDeployed(BLOCK),
      childDeployed(BLOCK, 0, CHILD_MARKET_0),
      childDeployed(BLOCK, 1, CHILD_MARKET_1),
    ]);

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.sessionId).toBe(0n);
    t.expect(session.deployer).toBe(DEPLOYER);
    t.expect(session.parentMarket).toBe(PARENT_MARKET);
    t.expect(session.outcomeCount).toBe(2n);
    t.expect(session.deployedChildCount).toBe(2n);
    t.expect(session.completedAt).toBe(BigInt(BLOCK));
    t.expect(session.marketName).toBe(MARKET_NAME);
    t.expect(session.outcomes).toEqual(OUTCOMES);
    t.expect(session.invalidToken).toBe(PARENT_INVALID);
    t.expect(session.outcomeTokens).toEqual([PARENT_OUTCOME_0, PARENT_OUTCOME_1]);
    t.expect(session.collateralToken).toBe(COLLATERAL);
    t.expect(session.collateralDecimals).toBe(18);
    t.expect(session.collateralSymbol).toBe("sDAI");
    t.expect(session.metadataUri).toBe(EXAMPLE_METADATA_URI);
    t.expect(session.metadataResolved).toBe(true);
    t.expect(session.title).toBe(EXAMPLE_METADATA.session.title);
    t.expect(session.itemNamePlural).toBe(EXAMPLE_METADATA.session.itemNamePlural);
    t.expect(session.blocks).toEqual(EXAMPLE_METADATA.session.blocks);
    // keyword is matched with `_ilike`, so what has to hold is that every term someone
    // might search for is findable in it - not the order they were concatenated in
    for (const term of [
      MARKET_NAME,
      ...OUTCOMES,
      EXAMPLE_METADATA.session.title,
      EXAMPLE_METADATA.session.description,
      FIRST_CHILD.displayName,
      SECOND_CHILD.displayName,
    ]) {
      t.expect(session.keyword, `searching "${term}"`).toContain(term);
    }
    // and that they stay separated: run two together and a search for one branch starts
    // matching the pair
    t.expect(session.keyword).not.toContain(`${FIRST_CHILD.displayName}${SECOND_CHILD.displayName}`);

    const child = await indexer.ChildMarket.getOrThrow(CHILD_MARKET_0);
    t.expect(child.session_id).toBe("0");
    t.expect(child.invalidToken).toBe(CHILD_0_INVALID);
    t.expect(child.parentOutcomeIndex).toBe(0n);
    t.expect(child.parentOutcome).toBe("Villeneuve");
    t.expect(child.marketName).toBe(CHILD_MARKET_NAME);
    const up = await indexer.Token.getOrThrow(CHILD_0_UP);
    t.expect(up.outcomeIndex).toBe(1);
    t.expect(up.childMarket_id).toBe(CHILD_MARKET_0);
    t.expect(up.decimals).toBe(18);
    t.expect(up.symbol).toBe("DUNE0-UP");
    t.expect((await indexer.Token.getOrThrow(CHILD_0_DOWN)).outcomeIndex).toBe(0);
    // the parent registered its outcome token; it prices every child on that outcome, so it names none
    const underlying = await indexer.Token.getOrThrow(PARENT_OUTCOME_0);
    t.expect(underlying.outcomeIndex).toBeUndefined();
    t.expect(underlying.childMarket_id).toBeUndefined();
    t.expect(underlying.decimals).toBe(18);
    t.expect(underlying.symbol).toBe("VILLENEUVE");
    t.expect(child.underlyingToken).toBe(PARENT_OUTCOME_0);

    t.expect(child.lowerBound).toBe(LOWER_BOUND);
    t.expect(child.upperBound).toBe(UPPER_BOUND);
    t.expect(child.displayName).toBe(FIRST_CHILD.displayName);
    t.expect(child.color).toBe(FIRST_CHILD.color);
    t.expect(child.blocks).toEqual(FIRST_CHILD.blocks);

    // the join is by outcomeIndex, so the second branch must get the second entry
    const second = await indexer.ChildMarket.getOrThrow(CHILD_MARKET_1);
    t.expect(second.parentOutcomeIndex).toBe(1n);
    t.expect(second.parentOutcome).toBe("Gerwig");
    t.expect(second.displayName).toBe(SECOND_CHILD.displayName);
  });

  it("leaves token decimals and symbol unset where the token does not answer", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [parentDeployed(BLOCK), childDeployed(BLOCK, 1, CHILD_MARKET_1)]);

    const token = await indexer.Token.getOrThrow(CHILD_1_UP);
    t.expect(token.decimals).toBeUndefined();
    t.expect(token.symbol).toBeUndefined();
  });

  it("counts children as a phased deploy progresses, completing on the last", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [parentDeployed(BLOCK), childDeployed(BLOCK + 1, 0, CHILD_MARKET_0)]);

    let session = await indexer.Session.getOrThrow("0");
    t.expect(session.deployedChildCount).toBe(1n);
    t.expect(session.completedAt).toBe(0n);

    await indexEvents(indexer, [childDeployed(BLOCK + 2, 1, CHILD_MARKET_1)]);

    session = await indexer.Session.getOrThrow("0");
    t.expect(session.deployedChildCount).toBe(2n);
    t.expect(session.completedAt).toBe(BigInt(BLOCK + 2));
  });

  it("still indexes a session whose uri we refuse to request", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [parentDeployed(BLOCK, ESCAPING_METADATA_URI)]);

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.metadataResolved).toBe(false);
    t.expect(session.title).toBeUndefined();
    t.expect(session.marketName).toBe(MARKET_NAME);

    // the document contributed nothing, and the fields it would have filled must collapse
    // rather than leave gaps a search would have to match through
    t.expect(session.keyword).toBe(session.keyword.trim());
    t.expect(session.keyword).not.toMatch(/\s{2}/);
  });

  it("leaves a shared outcome token as the first parent registered it", async (t) => {
    const indexer = createTestIndexer();
    // a second parent asking the same question gets the same wrapped tokens from Seer
    const twin = "0x00000000000000000000000000000000000dace1" as const;
    marketReads[twin] = marketReads[PARENT_MARKET]!;

    await indexEvents(indexer, [parentDeployed(BLOCK), parentDeployed(BLOCK + 1, EXAMPLE_METADATA_URI, 1n, twin)]);

    t.expect((await indexer.Session.getOrThrow("1")).outcomeTokens).toEqual([PARENT_OUTCOME_0, PARENT_OUTCOME_1]);
    t.expect(await indexer.Token.getAll()).toHaveLength(2);
  });

  it("keeps a child's tokens with the child that registered them first", async (t) => {
    const indexer = createTestIndexer();
    // a redeployed child asks the identical question, so Seer hands it the same tokens
    const twinChild = "0x0000000000000000000000000000000000000c0f" as const;
    marketReads[twinChild] = marketReads[CHILD_MARKET_0]!;

    await indexEvents(indexer, [
      parentDeployed(BLOCK),
      childDeployed(BLOCK, 0, CHILD_MARKET_0),
      childDeployed(BLOCK + 1, 0, twinChild),
    ]);

    t.expect((await indexer.Token.getOrThrow(CHILD_0_UP)).childMarket_id).toBe(CHILD_MARKET_0);
    t.expect((await indexer.ChildMarket.getOrThrow(twinChild)).upToken).toBe(CHILD_0_UP);
  });

  it("skips a child whose session was never opened, since the contract cannot emit one", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [
      parentDeployed(BLOCK),
      childDeployed(BLOCK, 0, CHILD_MARKET_0),
      // same batch, naming a session no ParentMarketDeployed ever opened
      childDeployed(BLOCK, 1, CHILD_MARKET_1, 7n),
    ]);

    await indexer.ChildMarket.getOrThrow(CHILD_MARKET_0);
    t.expect(await indexer.ChildMarket.get(CHILD_MARKET_1)).toBeUndefined();
    t.expect((await indexer.Session.getOrThrow("0")).deployedChildCount).toBe(1n);
  });

  it("leaves the invalid token unset where the parent refuses to answer for it", async (t) => {
    const indexer = createTestIndexer();
    // named outcomes read, `wrappedOutcome` does not
    const namedOnly = "0x00000000000000000000000000000000000dace0" as const;
    marketReads[namedOnly] = { marketName: MARKET_NAME, outcomes: OUTCOMES };

    await indexEvents(indexer, [parentDeployed(BLOCK, EXAMPLE_METADATA_URI, 0n, namedOnly)]);

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.invalidToken).toBeUndefined();
    t.expect(session.outcomes).toEqual(OUTCOMES);
  });

  it("indexes each session's parent tokens, INVALID included, and every market's condition", async (t) => {
    const indexer = createTestIndexer();
    const [parent, sibling, child] = [
      "0x00000000000000000000000000000000000c0de0",
      "0x00000000000000000000000000000000000c0de1",
      "0x00000000000000000000000000000000000c0de2",
    ] as const;
    const [parentCondition, childCondition] = [`0x${"ab".repeat(32)}`, `0x${"cd".repeat(32)}`];
    marketReads[parent] = { ...marketReads[PARENT_MARKET], conditionId: parentCondition };
    // a later parent asking the same question shares its condition
    marketReads[sibling] = { ...marketReads[PARENT_MARKET], conditionId: parentCondition };
    marketReads[child] = {
      ...childReads(CHILD_0_DOWN, CHILD_0_UP, PARENT_OUTCOME_0, CHILD_0_INVALID),
      conditionId: childCondition,
    };

    await indexer.process({
      chains: {
        31337: {
          simulate: [
            parentDeployed(BLOCK, EXAMPLE_METADATA_URI, 0n, parent),
            childDeployed(BLOCK, 0, child),
            resolved(parentCondition, [0n, 1n, 0n], BLOCK + 1),
            parentDeployed(BLOCK + 2, EXAMPLE_METADATA_URI, 1n, sibling),
          ],
        },
      },
    });

    const tokens = (await indexer.ParentOutcomeToken.getAll())
      .map((row) => [row.session_id, row.token, row.parentOutcomeIndex, row.invalid])
      .sort((a, b) => String(a).localeCompare(String(b)));
    t.expect(tokens).toEqual(
      ["0", "1"].flatMap((session) => [
        [session, PARENT_INVALID, 2n, true],
        [session, PARENT_OUTCOME_0, 0n, false],
        [session, PARENT_OUTCOME_1, 1n, false],
      ]),
    );
    t.expect(await indexer.MarketCondition.get(parent)).toEqual({
      id: parent,
      conditionId: parentCondition,
      payoutNumerators: [0n, 1n, 0n],
    });
    t.expect(await indexer.MarketCondition.get(sibling)).toEqual({
      id: sibling,
      conditionId: parentCondition,
      payoutNumerators: [0n, 1n, 0n],
    });
    t.expect(await indexer.MarketCondition.get(child)).toEqual({
      id: child,
      conditionId: childCondition,
      payoutNumerators: [],
    });
  });

  it("indexes a market that cannot be read, rather than dropping the session", async (t) => {
    const indexer = createTestIndexer();
    const unknownMarket = "0x00000000000000000000000000000000000dead0" as const;

    await indexEvents(indexer, [parentDeployed(BLOCK), childDeployed(BLOCK, 0, unknownMarket)]);

    const child = await indexer.ChildMarket.getOrThrow(unknownMarket);
    t.expect(child.marketName).toBe("");
    t.expect(child.lowerBound).toBe(0n);
    t.expect(child.upperBound).toBe(0n);
    // still counted, because the chain says the branch exists
    t.expect((await indexer.Session.getOrThrow("0")).deployedChildCount).toBe(1n);
  });
});

describe("a child market read that fails at the transport", () => {
  const flaky = "0x00000000000000000000000000000000000f1a00" as const;
  afterEach(() => unreachable.clear());

  it("stops the batch rather than index the child blank", async (t) => {
    const indexer = createTestIndexer();
    unreachable.add(flaky);

    await t.expect(indexEvents(indexer, [parentDeployed(BLOCK), childDeployed(BLOCK, 0, flaky)])).rejects.toThrow();
    t.expect(await indexer.ChildMarket.get(flaky)).toBeUndefined();
  });
});

describe("a condition resolved before a session's market names it", () => {
  it("splits a shared child's payout by what each session's tokens pay", async (t) => {
    const indexer = createTestIndexer();
    const [parentA, parentB, childA, childB] = [
      "0x00000000000000000000000000000000000e0ce0",
      "0x00000000000000000000000000000000000e0ce1",
      "0x00000000000000000000000000000000000e0c00",
      "0x00000000000000000000000000000000000e0c01",
    ] as const;
    const [parentCondition, childCondition] = [`0x${"e0".repeat(32)}`, `0x${"e1".repeat(32)}`];
    // sessions 0 and 1 ask the same questions, so their children share DOWN and UP
    for (const parent of [parentA, parentB]) {
      marketReads[parent] = { ...marketReads[PARENT_MARKET], conditionId: parentCondition };
    }
    for (const child of [childA, childB]) {
      marketReads[child] = {
        ...childReads(CHILD_0_DOWN, CHILD_0_UP, PARENT_OUTCOME_0, CHILD_0_INVALID),
        conditionId: childCondition,
      };
    }
    // what the ledger already credits: session 0 holds 100 DOWN, session 1 holds 50 UP
    for (const [session, token, amount, logIndex] of [
      ["0", CHILD_0_DOWN, 100n, 0],
      ["1", CHILD_0_UP, 50n, 1],
    ] as const) {
      await indexer.SessionMove.set({
        id: `${hashOf(1)}-${logIndex}-${EXECUTOR}-${session}`,
        account: EXECUTOR,
        session_id: session,
        token,
        amount,
        cost: 0n,
        shared: true,
        redeemed: false,
        logIndex,
        blockNumber: BigInt(BLOCK),
        transactionHash: hashOf(1),
      });
    }

    await indexer.process({
      chains: {
        31337: {
          simulate: [
            resolved(parentCondition, [1n, 0n, 0n], BLOCK),
            // DOWN pays 0.2 and UP 0.8
            resolved(childCondition, [2n, 8n, 0n], BLOCK),
            parentDeployed(BLOCK + 1, EXAMPLE_METADATA_URI, 0n, parentA),
            childDeployed(BLOCK + 1, 0, childA, 0n),
            parentDeployed(BLOCK + 2, EXAMPLE_METADATA_URI, 1n, parentB),
            childDeployed(BLOCK + 2, 0, childB, 1n),
            executorDeployed(DEPLOYER, EXECUTOR, BLOCK + 3),
            ...tx(hashOf(2), [
              transfer(CHILD_0_UP, EXECUTOR, CONDITIONAL_ROUTER, 50n, BLOCK + 10),
              transfer(CHILD_0_DOWN, EXECUTOR, CONDITIONAL_ROUTER, 100n, BLOCK + 10),
              transfer(COLLATERAL, CONDITIONAL_ROUTER, EXECUTOR, 60n, BLOCK + 10),
            ]),
          ],
        },
      },
    });

    const rows = (await indexer.Redeem.getAll())
      .map((row) => [row.session_id, row.childMarket_id, row.payout])
      .sort((a, b) => String(a).localeCompare(String(b)));
    t.expect(rows).toEqual([
      ["0", childA, 20n],
      ["1", childB, 40n],
    ]);
  });
});

/** Session 5, as the deploy handler leaves it when its document did not resolve; every child already deployed. */
const seedPending = (
  indexer: ReturnType<typeof createTestIndexer>,
  metadataRetryAt: bigint,
  overrides: Partial<Session> = {},
) =>
  indexer.Session.set({
    id: "5",
    sessionId: 5n,
    deployer: DEPLOYER,
    parentMarket: "0x0000000000000000000000000000000000000b05",
    outcomeCount: 2n,
    deployedChildCount: 2n,
    openedAt: BigInt(BLOCK),
    completedAt: BigInt(BLOCK),
    marketName: MARKET_NAME,
    outcomes: OUTCOMES,
    outcomeTokens: [],
    invalidToken: undefined,
    collateralToken: COLLATERAL,
    collateralDecimals: 18,
    collateralSymbol: "sDAI",
    openingTime: undefined,
    chainId: 31337,
    factory: SESSION_FACTORY,
    metadataUri: EXAMPLE_METADATA_URI,
    metadataResolved: false,
    metadataAttempts: 0,
    metadataRetryAt,
    group_id: undefined,
    groupIndex: undefined,
    groupStatus: "pending",
    title: undefined,
    description: undefined,
    heroImage: undefined,
    icon: undefined,
    itemName: undefined,
    itemNamePlural: undefined,
    blocks: [],
    keyword: MARKET_NAME,
    transactionHash: "0x",
    ...overrides,
  });

describe("a session whose metadata is unresolved", () => {
  it("is refetched when another session deploys after its retry is due", async (t) => {
    const indexer = createTestIndexer();
    await seedPending(indexer, BigInt(BLOCK + 1));

    await indexEvents(indexer, [parentDeployed(BLOCK + 1)]);

    const session = await indexer.Session.getOrThrow("5");
    t.expect(session.metadataResolved).toBe(true);
    t.expect(session.title).toBe(EXAMPLE_METADATA.session.title);
    t.expect(session.metadataAttempts).toBe(1);
    t.expect(session.metadataRetryAt).toBeUndefined();
    // the example document has no group
    t.expect(session.groupStatus).toBeUndefined();
  });

  it("is refetched when any session's child deploys after its retry is due", async (t) => {
    const indexer = createTestIndexer();
    await seedPending(indexer, BigInt(BLOCK + 2));

    await indexEvents(indexer, [parentDeployed(BLOCK), childDeployed(BLOCK + 2, 0, CHILD_MARKET_0)]);

    const session = await indexer.Session.getOrThrow("5");
    t.expect(session.metadataResolved).toBe(true);
    t.expect(session.metadataAttempts).toBe(1);
  });

  it("waits for its retry to be due", async (t) => {
    const indexer = createTestIndexer();
    await seedPending(indexer, BigInt(BLOCK + 2));

    await indexEvents(indexer, [parentDeployed(BLOCK + 1)]);

    const session = await indexer.Session.getOrThrow("5");
    t.expect(session.metadataResolved).toBe(false);
    t.expect(session.metadataAttempts).toBe(0);
    t.expect(session.groupStatus).toBe("pending");
  });
});

describe("a refetch of unresolved metadata", () => {
  beforeEach(() => {
    served.clear();
    requests.clear();
  });

  it("bypasses the cached failure on its first retry, within the deploy's batch", async (t) => {
    const indexer = createTestIndexer();
    served.set("flaky", (request) => (request === 1 ? UNUSABLE : EXAMPLE_METADATA));

    await indexEvents(indexer, [parentDeployed(BLOCK, "ipfs://flaky"), childDeployed(BLOCK + 600, 0, CHILD_MARKET_0)]);

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.metadataResolved).toBe(true);
    t.expect(session.metadataAttempts).toBe(1);
    t.expect(requests.get("flaky")).toBe(2);
  });

  it("doubles the wait after each failed retry", async (t) => {
    const indexer = createTestIndexer();
    served.set("never", () => UNUSABLE);

    await indexEvents(indexer, [
      parentDeployed(BLOCK, "ipfs://never"),
      // due 600 after the deploy's fetch; a failed retry is next due 1200 after it
      childDeployed(BLOCK + 600, 0, CHILD_MARKET_0),
      childDeployed(BLOCK + 1_799, 1, CHILD_MARKET_1),
    ]);

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.metadataResolved).toBe(false);
    t.expect(session.metadataAttempts).toBe(1);
    t.expect(session.metadataRetryAt).toBe(BigInt(BLOCK + 1_800));
    t.expect(requests.get("never")).toBe(2);
  });

  it("leaves a curated member in its group when its document resolves later", async (t) => {
    const indexer = createTestIndexer();
    const groupId = `${DEPLOYER}-devcon-8`;
    served.set("grouped", () => ({
      ...EXAMPLE_METADATA,
      group: { key: "own-key", title: "Own", index: 0, count: 1 },
    }));
    await indexer.SessionGroup.set({
      id: groupId,
      deployer: DEPLOYER,
      key: "devcon-8",
      title: "Devcon 8 events",
      count: 3,
      found: 1,
      chainId: 31337,
      factory: SESSION_FACTORY,
      collateralToken: COLLATERAL,
    });
    await seedPending(indexer, BigInt(BLOCK + 1), {
      parentMarket: "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c",
      metadataUri: "ipfs://grouped",
      group_id: groupId,
      groupIndex: 0,
      groupStatus: "member",
    });

    await indexEvents(indexer, [parentDeployed(BLOCK + 1)]);

    const session = await indexer.Session.getOrThrow("5");
    t.expect(session.metadataResolved).toBe(true);
    t.expect(session.group_id).toBe(groupId);
    t.expect(session.groupStatus).toBe("member");
    t.expect((await indexer.SessionGroup.getOrThrow(groupId)).found).toBe(1);
    t.expect(await indexer.SessionGroup.get(`${DEPLOYER}-own-key`)).toBeUndefined();
  });
});

describe("a session group's membership", () => {
  beforeEach(() => {
    served.clear();
    requests.clear();
  });

  const KEY = "k7Qz3vXp";
  const GROUP_ID = `${DEPLOYER}-${KEY}`;
  const OTHER_COLLATERAL = "0x000000000000000000000000000000000000c022" as const;

  /** Session `sessionId`, serving a document that claims `index` in group KEY. */
  const claimant = (block: number, sessionId: bigint, index: number, count = 3) => {
    served.set(`claim-${sessionId}`, () => ({
      ...EXAMPLE_METADATA,
      group: { key: KEY, title: "Claimed", index, count },
    }));

    return parentDeployed(block, `ipfs://claim-${sessionId}`, sessionId);
  };

  const seedGroup = (
    indexer: ReturnType<typeof createTestIndexer>,
    seat: { chainId: number; factory: string; collateralToken?: string },
  ) =>
    indexer.SessionGroup.set({
      id: GROUP_ID,
      deployer: DEPLOYER,
      key: KEY,
      title: "Seeded",
      count: 2,
      found: 0,
      collateralToken: COLLATERAL,
      ...seat,
    });

  it("records the session's chain and factory, and seats it in a group on the same ones", async (t) => {
    const indexer = createTestIndexer();
    await seedGroup(indexer, { chainId: 31337, factory: SESSION_FACTORY });

    await indexEvents(indexer, [claimant(BLOCK, 0n, 0)]);

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.chainId).toBe(31337);
    t.expect(session.factory).toBe(SESSION_FACTORY);
    t.expect(session.group_id).toBe(GROUP_ID);
    t.expect(session.groupStatus).toBe("member");
  });

  it("refuses a member whose chain or factory differs from the group's", async (t) => {
    for (const seat of [
      { chainId: 100, factory: SESSION_FACTORY },
      { chainId: 31337, factory: "0x0000000000000000000000000000000000000fac" },
      { chainId: 31337, factory: DEPLOYER },
    ]) {
      const indexer = createTestIndexer();
      await seedGroup(indexer, seat);

      await indexEvents(indexer, [claimant(BLOCK, 0n, 0)]);

      const session = await indexer.Session.getOrThrow("0");
      t.expect(session.groupStatus, JSON.stringify(seat)).toBe("refused");
      t.expect(session.group_id, JSON.stringify(seat)).toBeUndefined();
      t.expect((await indexer.SessionGroup.getOrThrow(GROUP_ID)).found, JSON.stringify(seat)).toBe(0);
    }
  });

  it("marks every claimant of a repeated index conflicting, a third one too", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [claimant(BLOCK, 0n, 1), claimant(BLOCK + 1, 1n, 1), claimant(BLOCK + 2, 2n, 1)]);

    for (const id of ["0", "1", "2"]) {
      t.expect((await indexer.Session.getOrThrow(id)).groupStatus, `session ${id}`).toBe("conflicting");
    }
    t.expect((await indexer.SessionGroup.getOrThrow(GROUP_ID)).found).toBe(3);
  });

  it("counts conflicting members among those found", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [
      claimant(BLOCK, 0n, 0, 2),
      claimant(BLOCK + 1, 1n, 1, 2),
      claimant(BLOCK + 2, 2n, 1, 2),
    ]);

    const row = await indexer.SessionGroup.getOrThrow(GROUP_ID);
    t.expect(row.count).toBe(2);
    t.expect(row.found).toBe(3);
  });

  it("leaves the members alone when a refused session claims a taken index", async (t) => {
    for (const seat of [
      { chainId: 100, factory: SESSION_FACTORY },
      { chainId: 31337, factory: "0x0000000000000000000000000000000000000fac" },
      { chainId: 31337, factory: SESSION_FACTORY, collateralToken: OTHER_COLLATERAL },
    ]) {
      const label = JSON.stringify(seat);
      const indexer = createTestIndexer();
      await seedGroup(indexer, seat);
      await indexer.SessionGroup.set({ ...(await indexer.SessionGroup.getOrThrow(GROUP_ID)), found: 1 });
      await seedPending(indexer, 0n, {
        ...seat,
        metadataResolved: true,
        metadataRetryAt: undefined,
        group_id: GROUP_ID,
        groupIndex: 0,
        groupStatus: "member",
      });

      await indexEvents(indexer, [claimant(BLOCK, 0n, 0)]);

      t.expect((await indexer.Session.getOrThrow("0")).groupStatus, label).toBe("refused");
      t.expect((await indexer.Session.getOrThrow("5")).groupStatus, label).toBe("member");
      t.expect((await indexer.SessionGroup.getOrThrow(GROUP_ID)).found, label).toBe(1);
    }
  });

  it("indexes a session whose group key is over the bound as pending, with no group", async (t) => {
    const indexer = createTestIndexer();
    served.set("long-key", () => ({
      ...EXAMPLE_METADATA,
      group: { key: "k".repeat(8_192), title: "Long key", index: 0, count: 1 },
    }));

    await indexEvents(indexer, [parentDeployed(BLOCK, "ipfs://long-key")]);

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.metadataResolved).toBe(false);
    t.expect(session.groupStatus).toBe("pending");
    t.expect(session.group_id).toBeUndefined();
    t.expect(await indexer.SessionGroup.getAll()).toHaveLength(0);
  });

  it("keeps the first member's count, whatever later members claim", async (t) => {
    const indexer = createTestIndexer();

    await indexEvents(indexer, [claimant(BLOCK, 0n, 0, 3), claimant(BLOCK + 1, 1n, 1, 2)]);

    const row = await indexer.SessionGroup.getOrThrow(GROUP_ID);
    t.expect(row.count).toBe(3);
    t.expect(row.found).toBe(2);
  });

  it("joins a document claiming a curated key to that group, conflicting on a shared index", async (t) => {
    const indexer = createTestIndexer();
    const curated = "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c" as const;
    const groupId = `${DEPLOYER}-devcon-8`;
    served.set("same-key", () => ({
      ...EXAMPLE_METADATA,
      group: { key: "devcon-8", title: "Same key", index: 0, count: 9 },
    }));
    marketReads[curated] = marketReads[PARENT_MARKET]!;

    await indexEvents(indexer, [
      parentDeployed(BLOCK, EXAMPLE_METADATA_URI, 13n, curated),
      parentDeployed(BLOCK + 1, "ipfs://same-key", 20n),
    ]);

    for (const id of ["13", "20"]) {
      const session = await indexer.Session.getOrThrow(id);
      t.expect(session.group_id, `session ${id}`).toBe(groupId);
      t.expect(session.groupIndex, `session ${id}`).toBe(0);
      t.expect(session.groupStatus, `session ${id}`).toBe("conflicting");
    }
    const row = await indexer.SessionGroup.getOrThrow(groupId);
    t.expect(row.found).toBe(2);
    t.expect(row.count).toBe(3);
    t.expect(await indexer.SessionGroup.getAll()).toHaveLength(1);
  });

  it("seats a curated parent in its group at deploy, though its document does not resolve", async (t) => {
    const indexer = createTestIndexer();
    const curated = "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c" as const;
    const groupId = `${DEPLOYER}-devcon-8`;
    served.set("never", () => UNUSABLE);
    marketReads[curated] = marketReads[PARENT_MARKET]!;

    await indexEvents(indexer, [parentDeployed(BLOCK, "ipfs://never", 13n, curated)]);

    const session = await indexer.Session.getOrThrow("13");
    t.expect(session.metadataResolved).toBe(false);
    t.expect(session.metadataRetryAt).toBe(BigInt(BLOCK + 600));
    t.expect(session.group_id).toBe(groupId);
    t.expect(session.groupIndex).toBe(0);
    t.expect(session.groupStatus).toBe("member");
    t.expect((await indexer.SessionGroup.getOrThrow(groupId)).found).toBe(1);
  });

  it("groups two members resolving in one sweep, conflicting on a shared index", async (t) => {
    for (const [first, second, status] of [
      [0, 1, "member"],
      [1, 1, "conflicting"],
    ] as const) {
      const indexer = createTestIndexer();
      let available = false;
      for (const [id, index] of [
        [0n, first],
        [1n, second],
      ] as const) {
        served.set(`late-${id}`, () =>
          available ? { ...EXAMPLE_METADATA, group: { key: KEY, title: "Late", index, count: 2 } } : UNUSABLE,
        );
      }

      await indexEvents(indexer, [
        parentDeployed(BLOCK, "ipfs://late-0", 0n),
        parentDeployed(BLOCK, "ipfs://late-1", 1n),
      ]);
      available = true;
      await indexer.process({ chains: { 31337: { simulate: [executorDeployed(DEPLOYER, EXECUTOR, BLOCK + 1_000)] } } });

      for (const id of ["0", "1"]) {
        const session = await indexer.Session.getOrThrow(id);
        t.expect(session.group_id, `${status}, session ${id}`).toBe(GROUP_ID);
        t.expect(session.groupStatus, `${status}, session ${id}`).toBe(status);
      }
      t.expect((await indexer.SessionGroup.getOrThrow(GROUP_ID)).found, status).toBe(2);
    }
  });

  it("keeps a rival marked conflicting by an earlier retry in the same sweep", async (t) => {
    const indexer = createTestIndexer();
    served.set("claims-0", () => ({ ...EXAMPLE_METADATA, group: { key: KEY, title: "Claimed", index: 0, count: 2 } }));
    served.set("never", () => UNUSABLE);
    await seedGroup(indexer, { chainId: 31337, factory: SESSION_FACTORY });
    await indexer.SessionGroup.set({ ...(await indexer.SessionGroup.getOrThrow(GROUP_ID)), found: 1 });
    await seedPending(indexer, BigInt(BLOCK + 1), { metadataUri: "ipfs://claims-0" });
    await seedPending(indexer, BigInt(BLOCK + 1), {
      id: "6",
      sessionId: 6n,
      metadataUri: "ipfs://never",
      group_id: GROUP_ID,
      groupIndex: 0,
      groupStatus: "member",
    });

    await indexEvents(indexer, [parentDeployed(BLOCK + 1)]);

    t.expect((await indexer.Session.getOrThrow("5")).groupStatus).toBe("conflicting");
    t.expect((await indexer.Session.getOrThrow("6")).groupStatus).toBe("conflicting");
    t.expect((await indexer.SessionGroup.getOrThrow(GROUP_ID)).found).toBe(2);
  });
});

describe("a refetch of unresolved metadata, by block", () => {
  beforeEach(() => {
    served.clear();
    requests.clear();
  });

  /** An event outside SessionFactory, so only the block sweep can run a retry. */
  const unrelated = (block: number) => executorDeployed(DEPLOYER, EXECUTOR, block);

  it("falls due on block numbers, not timestamps", async (t) => {
    const indexer = createTestIndexer();
    served.set("never", () => UNUSABLE);

    await indexEvents(indexer, [
      { ...parentDeployed(BLOCK, "ipfs://never"), block: { number: BLOCK, timestamp: 1_700_000_000 } },
    ]);

    t.expect((await indexer.Session.getOrThrow("0")).metadataRetryAt).toBe(BigInt(BLOCK + 600));
  });

  it("is not run early by a SessionFactory event whose timestamp is past the due block", async (t) => {
    const indexer = createTestIndexer();
    await seedPending(indexer, BigInt(BLOCK + 600));
    const at = { number: BLOCK + 1, timestamp: 1_700_000_000 };

    await indexEvents(indexer, [
      { ...parentDeployed(BLOCK + 1, EXAMPLE_METADATA_URI, 0n), block: at },
      { ...childDeployed(BLOCK + 1, 0, CHILD_MARKET_0), block: at },
    ]);

    const session = await indexer.Session.getOrThrow("5");
    t.expect(session.metadataAttempts).toBe(0);
    t.expect(session.metadataResolved).toBe(false);
  });

  it("runs on a quiet chain, with no SessionFactory event after the deploy", async (t) => {
    const indexer = createTestIndexer();
    let available = false;
    served.set("late", () => (available ? EXAMPLE_METADATA : UNUSABLE));

    await indexEvents(indexer, [parentDeployed(BLOCK, "ipfs://late")]);
    available = true;
    await indexer.process({ chains: { 31337: { simulate: [unrelated(BLOCK + 30_000)] } } });

    const session = await indexer.Session.getOrThrow("0");
    t.expect(session.metadataResolved).toBe(true);
    t.expect(session.metadataRetryAt).toBeUndefined();
  });

  it("is due within 4800 blocks of a gateway recovering, after a long outage", async (t) => {
    const indexer = createTestIndexer();
    let available = false;
    served.set("outage", () => (available ? EXAMPLE_METADATA : UNUSABLE));

    await indexEvents(indexer, [parentDeployed(BLOCK, "ipfs://outage")]);
    await indexer.process({ chains: { 31337: { simulate: [unrelated(BLOCK + 400_000)] } } });
    const stuck = await indexer.Session.getOrThrow("0");
    t.expect(stuck.metadataResolved).toBe(false);
    t.expect(stuck.metadataAttempts).toBeGreaterThan(80);

    available = true;
    await indexer.process({ chains: { 31337: { simulate: [unrelated(BLOCK + 400_000 + 4_800 + 600)] } } });

    t.expect((await indexer.Session.getOrThrow("0")).metadataResolved).toBe(true);
  });

  it("is still rescheduled after thousands of failed attempts", async (t) => {
    const indexer = createTestIndexer();
    let available = false;
    served.set("outage", () => (available ? EXAMPLE_METADATA : UNUSABLE));
    await seedPending(indexer, BigInt(BLOCK + 1), { metadataUri: "ipfs://outage", metadataAttempts: 10_000 });

    await indexer.process({ chains: { 31337: { simulate: [unrelated(BLOCK + 1_200)] } } });
    const stuck = await indexer.Session.getOrThrow("5");
    t.expect(stuck.metadataAttempts).toBe(10_001);
    t.expect(stuck.metadataRetryAt).toBeDefined();

    available = true;
    await indexer.process({ chains: { 31337: { simulate: [unrelated(BLOCK + 1_200 + 4_800 + 600)] } } });

    t.expect((await indexer.Session.getOrThrow("5")).metadataResolved).toBe(true);
  });

  it("does not reuse another session's cached failure for the same document", async (t) => {
    const indexer = createTestIndexer();
    // the first two requests fail, one per session's deploy
    served.set("shared", (request) => (request <= 2 ? UNUSABLE : EXAMPLE_METADATA));

    await indexEvents(indexer, [
      parentDeployed(BLOCK, "ipfs://shared", 0n),
      parentDeployed(BLOCK + 1, "ipfs://shared", 1n),
    ]);
    await indexer.process({ chains: { 31337: { simulate: [unrelated(BLOCK + 1_000)] } } });

    t.expect(requests.get("shared")).toBe(4);
    for (const id of ["0", "1"]) {
      const session = await indexer.Session.getOrThrow(id);
      t.expect(session.metadataResolved, `session ${id}`).toBe(true);
      t.expect(session.metadataAttempts, `session ${id}`).toBe(1);
    }
  });
});

describe("a refetch of unresolved metadata while the indexer syncs", () => {
  beforeEach(() => {
    served.clear();
    requests.clear();
  });
  afterEach(() => {
    process.env.ENVIO_METADATA_RETRY_DURING_SYNC = "true";
  });

  it("waits for realtime, leaving a due retry due and the gateway unasked", async (t) => {
    process.env.ENVIO_METADATA_RETRY_DURING_SYNC = "false";
    const indexer = createTestIndexer();
    served.set("late", () => EXAMPLE_METADATA);
    await seedPending(indexer, BigInt(BLOCK + 600), { metadataUri: "ipfs://late" });

    await indexer.process({
      chains: { 31337: { simulate: [executorDeployed(DEPLOYER, EXECUTOR, BLOCK + 1_200)] } },
    });

    const session = await indexer.Session.getOrThrow("5");
    t.expect(session.metadataAttempts).toBe(0);
    t.expect(session.metadataResolved).toBe(false);
    t.expect(session.metadataRetryAt).toBe(BigInt(BLOCK + 600));
    t.expect(requests.get("late")).toBeUndefined();
  });
});

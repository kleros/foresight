import { createTestIndexer } from "envio";
import { createServer, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import { decodeFunctionData, encodeFunctionResult, getAddress, type Hex } from "viem";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { EXAMPLE_METADATA, EXAMPLE_METADATA_CID, EXAMPLE_METADATA_URI } from "@foresight/session-metadata";

import { abi as erc20Abi } from "../../abis/Erc20";
import { abi as seerMarketAbi } from "../../abis/SeerMarket";
import { abi as seerMarketFactoryAbi } from "../../abis/SeerMarketFactory";
import { abi as sessionFactoryViewsAbi } from "../../abis/SessionFactoryViews";
import { BLOCK } from "../support/harness";

const readableAbi = [...seerMarketAbi, ...erc20Abi, ...seerMarketFactoryAbi, ...sessionFactoryViewsAbi];

/** The configured SessionFactory address in config.localhost.yaml, which simulated events carry. */
const SESSION_FACTORY = "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512";
const SEER_FACTORY = "0x00000000000000000000000000000000000005ee";
const COLLATERAL = "0x000000000000000000000000000000000000c011";
const PARENT_MARKET = "0x0000000000000000000000000000000000000ace";
const PARENT_OUTCOME_0 = "0x00000000000000000000000000000000000000a1";
const PARENT_OUTCOME_1 = "0x00000000000000000000000000000000000000a2";
const CHILD_MARKET = "0x0000000000000000000000000000000000000c00";
const CHILD_DOWN = "0x0000000000000000000000000000000000000d00";
const CHILD_UP = "0x0000000000000000000000000000000000000d01";
const DEPLOYER = "0x0000000000000000000000000000000000000de9";

const wrapped = (token: string) => [token, "0x"];
const erc20 = { decimals: 18, symbol: "T" };

const reads: Record<string, Record<string, unknown>> = {
  [SESSION_FACTORY]: { seerMarketFactory: SEER_FACTORY },
  [SEER_FACTORY]: { collateralToken: COLLATERAL },
  [COLLATERAL]: erc20,
  [PARENT_MARKET]: {
    marketName: "Q",
    outcomes: ["A", "B"],
    realityProxy: "0x0000000000000000000000000000000000000e00",
    wrappedOutcome: [
      wrapped(PARENT_OUTCOME_0),
      wrapped(PARENT_OUTCOME_1),
      wrapped("0x00000000000000000000000000000000000000a0"),
    ],
  },
  [CHILD_MARKET]: {
    marketName: "C",
    lowerBound: 0n,
    upperBound: 10n,
    wrappedOutcome: [wrapped(CHILD_DOWN), wrapped(CHILD_UP), wrapped("0x0000000000000000000000000000000000000d02")],
    parentWrappedOutcome: wrapped(PARENT_OUTCOME_0),
  },
  [PARENT_OUTCOME_0]: erc20,
  [PARENT_OUTCOME_1]: erc20,
  [CHILD_DOWN]: erc20,
  [CHILD_UP]: erc20,
};

/** The one read a lagging node answers with no code; every read missing from `reads` reverts. */
let lagging: { to: string; functionName: string } | undefined;

type RpcCall = { id: number; method: string; params: [{ to: string; data: Hex }] };

const answer = (call: RpcCall) => {
  if (call.method !== "eth_call") return { jsonrpc: "2.0", id: call.id, result: "0x7a69" };
  const { to, data } = call.params[0];
  const { functionName, args } = decodeFunctionData({ abi: readableAbi, data });
  if (lagging?.to === to.toLowerCase() && lagging.functionName === functionName) {
    return { jsonrpc: "2.0", id: call.id, result: "0x" };
  }
  const known = reads[to.toLowerCase()]?.[functionName];
  const result = Array.isArray(known) && args?.length ? known[Number(args[0])] : known;
  if (result === undefined) return { jsonrpc: "2.0", id: call.id, error: { code: 3, message: "execution reverted" } };
  return {
    jsonrpc: "2.0",
    id: call.id,
    result: encodeFunctionResult({ abi: readableAbi, functionName, result } as never),
  };
};

let server: Server;

beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.method === "GET") {
      const found = request.url === `/ipfs/${EXAMPLE_METADATA_CID}`;
      response
        .writeHead(found ? 200 : 404, { "content-type": "application/json" })
        .end(JSON.stringify(EXAMPLE_METADATA));
      return;
    }
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const payload = JSON.parse(body) as RpcCall | RpcCall[];
      const answers = (Array.isArray(payload) ? payload : [payload]).map(answer);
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
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const deploy = [
  {
    contract: "SessionFactory" as const,
    event: "ParentMarketDeployed" as const,
    block: { number: BLOCK, timestamp: BLOCK },
    params: {
      sessionId: 0n,
      deployer: getAddress(DEPLOYER),
      parentMarket: getAddress(PARENT_MARKET),
      outcomeCount: 2n,
      metadataUri: EXAMPLE_METADATA_URI,
    },
  },
  {
    contract: "SessionFactory" as const,
    event: "ChildMarketDeployed" as const,
    block: { number: BLOCK, timestamp: BLOCK },
    params: {
      sessionId: 0n,
      parentOutcomeIndex: 0n,
      childMarket: getAddress(CHILD_MARKET),
      parentMarket: getAddress(PARENT_MARKET),
    },
  },
];

const indexDeploy = async () => {
  const indexer = createTestIndexer();
  await indexer.process({ chains: { 31337: { simulate: deploy } } });
  return indexer;
};

afterEach(() => {
  lagging = undefined;
});

describe("a session deploy read from a node that has not caught up", () => {
  it.each([
    ["the collateral", SESSION_FACTORY, "seerMarketFactory"],
    ["the collateral's decimals", COLLATERAL, "decimals"],
    ["a parent outcome token", PARENT_OUTCOME_0, "decimals"],
    ["a child outcome token", CHILD_DOWN, "decimals"],
    ["the parent market", PARENT_MARKET, "marketName"],
    ["the parent's opening time", PARENT_MARKET, "questionsIds"],
    ["the child market", CHILD_MARKET, "marketName"],
  ])(
    "stops the batch when %s answers with no code",
    async (_, to, functionName) => {
      lagging = { to, functionName };
      await expect(indexDeploy()).rejects.toThrow();
    },
    30_000,
  );

  it("indexes the deploy when every read answers", async (t) => {
    const indexer = await indexDeploy();
    t.expect((await indexer.Session.getOrThrow("0")).collateralDecimals).toBe(18);
    t.expect((await indexer.Token.getOrThrow(CHILD_DOWN)).decimals).toBe(18);
    t.expect((await indexer.ChildMarket.getOrThrow(CHILD_MARKET)).marketName).toBe("C");
  });
});

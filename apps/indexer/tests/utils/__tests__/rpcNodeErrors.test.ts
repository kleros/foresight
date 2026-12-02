import type { EffectContext } from "envio";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { afterAll, afterEach, describe, it } from "vitest";

import { UNAVAILABLE } from "../../../src/utils/unavailable";

const CHAIN_ID = 31337;
const MARKET = "0x0000000000000000000000000000000000000ace";
const FACTORY = "0x0000000000000000000000000000000000000fac";
const TOKEN = "0x0000000000000000000000000000000000000a01";

const HARDHAT_REVERT =
  "Error: Transaction reverted: function selector was not recognized and there's no fallback function";

type Mode = "hardhat-revert" | "internal-string" | "no-code";
let mode: Mode = "hardhat-revert";

type RpcCall = { id: number; method: string };

const answer = (call: RpcCall) => {
  if (call.method !== "eth_call") return { jsonrpc: "2.0", id: call.id, result: "0x7a69" };
  if (mode === "no-code") return { jsonrpc: "2.0", id: call.id, result: "0x" };
  const error =
    mode === "hardhat-revert"
      ? { code: -32603, message: HARDHAT_REVERT, data: { message: HARDHAT_REVERT, data: "0x" } }
      : { code: -32603, message: "Internal error: request reverted to fallback", data: "System.TimeoutException" };
  return { jsonrpc: "2.0", id: call.id, error };
};

const server = createServer((request: IncomingMessage, response: ServerResponse) => {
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
process.env.ENVIO_LOCALHOST_RPC_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const { fetchChildMarket } = await import("../../../src/utils/contracts/fetchChildMarket");
const { fetchParentMarket } = await import("../../../src/utils/contracts/fetchParentMarket");
const { fetchOpeningTime } = await import("../../../src/utils/contracts/fetchOpeningTime");
const { fetchCollateral } = await import("../../../src/utils/contracts/fetchCollateral");
const { fetchToken } = await import("../../../src/utils/contracts/fetchToken");

type Runnable = { handler: (args: { input: unknown; context: EffectContext }) => Promise<unknown> };

const context = {
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  cache: true,
  chain: { id: CHAIN_ID },
} as unknown as EffectContext;

/** Runs an effect's handler as envio would; a rejection is what keeps envio from caching it. */
const run = (effect: unknown, input: unknown) => (effect as Runnable).handler({ input, context });

const marketEffects = [
  ["child market", fetchChildMarket, { chainId: CHAIN_ID, address: MARKET, deployed: true }],
  ["parent market", fetchParentMarket, { chainId: CHAIN_ID, address: MARKET, outcomeCount: 2, deployed: true }],
  ["opening time", fetchOpeningTime, { chainId: CHAIN_ID, address: MARKET, deployed: true }],
] as const;

afterEach(() => {
  mode = "hardhat-revert";
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe("a node's -32603 with error text for data", () => {
  it("rejects, so envio does not cache a blank, though its message says revert", async (t) => {
    mode = "internal-string";
    for (const [name, effect, input] of marketEffects) {
      await t.expect(run(effect, input), name).rejects.toBeDefined();
    }
  }, 60_000);
});

describe("hardhat's -32603 for a revert without revert data", () => {
  it("resolves as the contract's refusal, which envio caches", async (t) => {
    await t.expect(run(fetchChildMarket, marketEffects[0][2])).resolves.toMatchObject({ marketName: UNAVAILABLE });
    await t.expect(run(fetchParentMarket, marketEffects[1][2])).resolves.toMatchObject({ marketName: UNAVAILABLE });
    await t.expect(run(fetchOpeningTime, marketEffects[2][2])).resolves.toBeNull();
  });
});

describe("collateral and token reads of contracts the indexer saw deployed", () => {
  it("reject on an empty answer, so envio does not cache a lagging node's nulls", async (t) => {
    mode = "no-code";
    await t
      .expect(run(fetchCollateral, { chainId: CHAIN_ID, factory: FACTORY, deployed: true }), "collateral")
      .rejects.toBeDefined();
    await t
      .expect(run(fetchToken, { chainId: CHAIN_ID, address: TOKEN, deployed: true }), "token")
      .rejects.toBeDefined();
  });
});

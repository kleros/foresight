import type { EffectContext } from "envio";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { decodeFunctionData, encodeFunctionResult, type Hex } from "viem";
import { afterAll, afterEach, describe, it } from "vitest";

import { abi as seerMarketAbi } from "../../../abis/SeerMarket";

const CHAIN_ID = 31337;
const MARKET = "0x0000000000000000000000000000000000000ace";
const TOKEN = "0x0000000000000000000000000000000000000a01";

type Mode = "internal" | "no-code" | "outcome-limit";
let mode: Mode = "internal";
let limited: "outcomes" | "wrappedOutcome" = "outcomes";

type RpcCall = { id: number; method: string; params: [{ data: Hex }] };

const market = (call: RpcCall) => {
  const { functionName, args } = decodeFunctionData({ abi: seerMarketAbi, data: call.params[0].data });
  if (functionName === limited && args?.[0] === 1n) {
    return { jsonrpc: "2.0", id: call.id, error: { code: -32005, message: "limit exceeded" } };
  }
  const result = functionName === "wrappedOutcome" ? [TOKEN, "0x"] : functionName === "outcomes" ? "Yes" : "Q";
  return {
    jsonrpc: "2.0",
    id: call.id,
    result: encodeFunctionResult({ abi: seerMarketAbi, functionName, result } as never),
  };
};

const answer = (call: RpcCall) => {
  if (call.method !== "eth_call") return { jsonrpc: "2.0", id: call.id, result: "0x7a69" };
  if (mode === "no-code") return { jsonrpc: "2.0", id: call.id, result: "0x" };
  if (mode === "outcome-limit") return market(call);
  return {
    jsonrpc: "2.0",
    id: call.id,
    error: { code: -32603, message: "Internal error: upstream request timed out" },
  };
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

type Runnable = { handler: (args: { input: unknown; context: EffectContext }) => Promise<unknown> };

const context = {
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  cache: true,
  chain: { id: CHAIN_ID },
} as unknown as EffectContext;

/** Runs an effect's handler as envio would; a rejection is what keeps envio from caching it. */
const run = (effect: unknown, input: unknown) => (effect as Runnable).handler({ input, context });

const effects = [
  ["child market", fetchChildMarket, { chainId: CHAIN_ID, address: MARKET, deployed: true }],
  ["parent market", fetchParentMarket, { chainId: CHAIN_ID, address: MARKET, outcomeCount: 2, deployed: true }],
  ["opening time", fetchOpeningTime, { chainId: CHAIN_ID, address: MARKET, deployed: true }],
] as const;

afterEach(() => {
  mode = "internal";
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe("contract reads a node fails", () => {
  it("rejects on a node's -32603 internal error, so envio does not cache a blank", async (t) => {
    for (const [name, effect, input] of effects) {
      await t.expect(run(effect, input), name).rejects.toBeDefined();
    }
  }, 30_000);

  it("rejects on an empty answer for a contract the indexer saw deployed", async (t) => {
    mode = "no-code";
    for (const [name, effect, input] of effects) {
      await t.expect(run(effect, input), name).rejects.toBeDefined();
    }
  });

  it("rejects the parent market when one outcome's read alone fails at the node", async (t) => {
    mode = "outcome-limit";
    for (const read of ["outcomes", "wrappedOutcome"] as const) {
      limited = read;
      await t.expect(run(fetchParentMarket, effects[1][2]), read).rejects.toBeDefined();
    }
  }, 30_000);
});

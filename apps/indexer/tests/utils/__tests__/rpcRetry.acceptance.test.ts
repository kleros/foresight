import type { EffectContext } from "envio";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { afterAll, afterEach, describe, it, vi } from "vitest";

import { isAvailable, UNAVAILABLE } from "../../../src/utils/unavailable";

const CHAIN_ID = 31337;
const MARKET = "0x0000000000000000000000000000000000000ace" as const;
const realSetTimeout = globalThis.setTimeout;
const realWait = (ms: number) => new Promise<void>((resolve) => realSetTimeout(resolve, ms));

type Mode = "timeout" | "http-error" | "revert" | "no-code";
let mode: Mode = "revert";

type RpcCall = { id: number; method: string; params?: unknown };

/** Every hung eth_call, with the fake clock at arrival and at the client closing it. */
const hung: { arrivedAt: number; closedAt?: number; response: ServerResponse }[] = [];

const answer = (call: RpcCall) => {
  if (call.method !== "eth_call") return { jsonrpc: "2.0", id: call.id, result: "0x7a69" };
  if (mode === "no-code") return { jsonrpc: "2.0", id: call.id, result: "0x" };
  return { jsonrpc: "2.0", id: call.id, error: { code: 3, message: "execution reverted" } };
};

const handle = (request: IncomingMessage, response: ServerResponse) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    const payload = JSON.parse(body) as RpcCall | RpcCall[];
    const calls = Array.isArray(payload) ? payload : [payload];
    const hasEthCall = calls.some((call) => call.method === "eth_call");

    if (hasEthCall && mode === "http-error") {
      response.writeHead(503).end();
      return;
    }
    if (hasEthCall && mode === "timeout") {
      const entry: (typeof hung)[number] = { arrivedAt: Date.now(), response };
      hung.push(entry);
      request.socket.on("close", () => (entry.closedAt ??= Date.now()));
      response.on("close", () => (entry.closedAt ??= Date.now()));
      return;
    }
    const answers = calls.map(answer);
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify(Array.isArray(payload) ? answers : answers[0]));
  });
};

const server: Server = createServer(handle);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
process.env.ENVIO_LOCALHOST_RPC_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const { fetchChildMarket } = await import("../../../src/utils/contracts/fetchChildMarket");
const { fetchParentMarket } = await import("../../../src/utils/contracts/fetchParentMarket");
const { fetchOpeningTime } = await import("../../../src/utils/contracts/fetchOpeningTime");
const { getClient } = await import("../../../src/utils/client");

type Runnable = { handler: (args: { input: unknown; context: EffectContext }) => Promise<unknown> };

const context = {
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  cache: true,
  chain: { id: CHAIN_ID },
  effect: (effect: unknown, input: unknown) => (effect as Runnable).handler({ input, context }),
} as unknown as EffectContext;

/** Runs an effect's handler as envio would; a rejection is what keeps envio from caching it. */
const run = (effect: unknown, input: unknown) => (effect as Runnable).handler({ input, context });

/** Settles a promise under fake timers, advancing the clock while real I/O runs between steps. */
async function settle<T>(promise: Promise<T>, maxFakeMs = 30 * 60_000, stepMs = 5_000) {
  let outcome: { ok: true; value: T } | { ok: false; error: unknown } | undefined;
  promise.then(
    (value) => (outcome = { ok: true, value }),
    (error: unknown) => (outcome = { ok: false, error }),
  );
  for (let elapsed = 0; outcome === undefined && elapsed <= maxFakeMs; elapsed += stepMs) {
    await realWait(2);
    if (outcome !== undefined) break;
    await vi.advanceTimersByTimeAsync(stepMs);
  }
  await realWait(2);
  return outcome;
}

const useFakeClock = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });

afterEach(() => {
  vi.useRealTimers();
  for (const { response } of hung.splice(0)) response.destroy();
  mode = "revert";
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const childInput = { chainId: CHAIN_ID, address: MARKET };
const parentInput = { chainId: CHAIN_ID, address: MARKET, outcomeCount: 2 };
const openingInput = { chainId: CHAIN_ID, address: MARKET };

describe("issue 2026-12-01-foresight-indexer-rpc-retry acceptance", () => {
  it("A1 a child market read failing at the transport throws; one the contract refuses resolves as unavailable", async (t) => {
    mode = "http-error";
    await t.expect(run(fetchChildMarket, childInput), "HTTP 503").rejects.toBeDefined();

    useFakeClock();
    mode = "timeout";
    const timedOut = await settle(run(fetchChildMarket, childInput));
    vi.useRealTimers();
    t.expect(hung.length, "the read reached the node and hung").toBeGreaterThan(0);
    t.expect(timedOut, "the timed-out read settled").toBeDefined();
    t.expect(timedOut!.ok, "a timed-out read throws instead of resolving blank").toBe(false);

    for (const refusal of ["revert", "no-code"] as const) {
      mode = refusal;
      const child = await run(fetchChildMarket, childInput);
      t.expect(child, refusal).toMatchObject({ marketName: UNAVAILABLE });
    }
  }, 60_000);

  it("A2 the parent market and opening time reads throw on a transport failure and resolve on a refusal", async (t) => {
    for (const [name, effect, input] of [
      ["parent market", fetchParentMarket, parentInput],
      ["opening time", fetchOpeningTime, openingInput],
    ] as const) {
      mode = "http-error";
      await t.expect(run(effect, input), `${name}: HTTP 503`).rejects.toBeDefined();

      useFakeClock();
      mode = "timeout";
      const timedOut = await settle(run(effect, input));
      vi.useRealTimers();
      t.expect(hung.length, `${name}: the read reached the node and hung`).toBeGreaterThan(0);
      for (const { response } of hung.splice(0)) response.destroy();
      t.expect(timedOut, `${name}: the timed-out read settled`).toBeDefined();
      t.expect(timedOut!.ok, `${name}: a timed-out read throws instead of resolving blank`).toBe(false);

      for (const refusal of ["revert", "no-code"] as const) {
        mode = refusal;
        await t.expect(run(effect, input), `${name}: ${refusal}`).resolves.toBeDefined();
      }
    }

    mode = "revert";
    const parent = (await run(fetchParentMarket, parentInput)) as { outcomeTokens: (string | undefined)[] };
    t.expect(parent.outcomeTokens.some(isAvailable), "a refused parent has no readable outcome token").toBe(false);
  }, 120_000);

  it("A3 the RPC client waits 60 s for an answer before failing a request", async (t) => {
    useFakeClock();
    mode = "timeout";
    const client = getClient(CHAIN_ID);
    const request = client.request({
      method: "eth_call",
      params: [{ to: MARKET, data: "0x06fdde03" }, "latest"],
    } as never);
    request.catch(() => {});

    for (let i = 0; i < 1_000 && hung.length === 0; i++) {
      await vi.advanceTimersByTimeAsync(1);
      await realWait(1);
    }
    t.expect(hung.length, "the request reached the node").toBeGreaterThan(0);
    const [first] = hung;

    const step = 250;
    while (first!.closedAt === undefined && Date.now() - first!.arrivedAt < 70_000) {
      await vi.advanceTimersByTimeAsync(step);
      await realWait(3);
    }

    t.expect(first!.closedAt, "the client gave up on the request").toBeDefined();
    const waited = first!.closedAt! - first!.arrivedAt;
    t.expect(waited).toBeGreaterThanOrEqual(60_000);
    t.expect(waited).toBeLessThanOrEqual(60_000 + 2 * step);
  }, 60_000);
});

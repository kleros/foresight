import type { EffectContext } from "envio";
import { afterEach, describe, it, vi } from "vitest";

import { tryFetchIpfsFile } from "../../src/utils/ipfs";

const silentContext: EffectContext = {
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  effect: () => Promise.reject(new Error("unused")),
  cache: false,
  chain: { id: 100 },
};

describe("tryFetchIpfsFile against a gateway that does not answer", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives up on it at its timeout and asks the next gateway", async (t) => {
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        signals.push(init?.signal);
        if (signals.length === 1) return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));

        return Promise.resolve(
          new Response(JSON.stringify({ ok: url }), { headers: { "content-type": "application/json" } }),
        );
      }),
    );

    const document = await tryFetchIpfsFile("QmCid", silentContext);

    t.expect(signals).toHaveLength(2);
    t.expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
    t.expect(document).toEqual({ ok: "https://ipfs.io/ipfs/QmCid" });
  });
});

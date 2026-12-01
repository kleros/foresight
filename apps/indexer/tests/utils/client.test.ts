import { afterEach, describe, it, vi } from "vitest";

import { getClient, rpcTimeout, rpcUrls } from "../../src/utils/client";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("rpcUrls", () => {
  it("uses only the env urls for gnosis when any are set, so a fork never leaks reads to real gnosis", (t) => {
    vi.stubEnv("ENVIO_GNOSIS_RPC_URL", "http://localhost:8545");
    vi.stubEnv("ENVIO_GNOSIS_FALLBACK_RPC_URL", "");
    t.expect(rpcUrls(100)).toEqual(["http://localhost:8545"]);

    vi.stubEnv("ENVIO_GNOSIS_FALLBACK_RPC_URL", "http://localhost:8546");
    t.expect(rpcUrls(100)).toEqual(["http://localhost:8545", "http://localhost:8546"]);
  });

  it("falls back to the public gnosis RPCs only when no env url is set", (t) => {
    vi.stubEnv("ENVIO_GNOSIS_RPC_URL", "");
    vi.stubEnv("ENVIO_GNOSIS_FALLBACK_RPC_URL", "");
    t.expect(rpcUrls(100)).toEqual(["https://rpc.gnosischain.com", "https://rpc.gnosis.gateway.fm"]);
  });

  it("throws for a chain with no configured RPC", (t) => {
    t.expect(() => rpcUrls(1)).toThrow("No RPC configured for chain 1");
  });
});

describe("rpcTimeout", () => {
  it("waits 60 s on a local node and keeps viem's default elsewhere", (t) => {
    t.expect(rpcTimeout("http://localhost:8545")).toBe(60_000);
    t.expect(rpcTimeout("http://127.0.0.1:61234")).toBe(60_000);
    t.expect(rpcTimeout("https://rpc.gnosischain.com")).toBeUndefined();
    t.expect(rpcTimeout("https://localhost.example.com")).toBeUndefined();
  });
});

describe("getClient", () => {
  it("gives each url its own timeout", (t) => {
    vi.stubEnv("ENVIO_GNOSIS_RPC_URL", "https://gnosis.example");
    vi.stubEnv("ENVIO_GNOSIS_FALLBACK_RPC_URL", "http://127.0.0.1:8546");
    const { transports } = getClient(100).transport;
    t.expect(Array.isArray(transports) && transports.map(({ config }) => config.timeout)).toEqual([10_000, 60_000]);
  });
});

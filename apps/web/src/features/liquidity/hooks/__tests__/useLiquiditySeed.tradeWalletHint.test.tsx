import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { connect, createConfig, custom, disconnect, injected } from "@wagmi/core";
import type { Address } from "viem";
import { gnosis, mainnet } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WagmiProvider } from "wagmi";

import { STALE_TIME } from "@/lib/query";

import { ATOMIC_BATCHING_REREAD_MS } from "../../api/getAtomicBatching";
import { branch, owner, session, userSqrtPrice } from "../../flow/__tests__/support/session";
import { planSeed } from "../../flow/plan";
import { TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES } from "../../oracle/tolerances";
import type { SeedInput, SessionPools } from "../../types";
import { useLiquiditySeed } from "../useLiquiditySeed";

type Answer = { capabilities: unknown } | { code: number } | "never";

const config = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/lib/web3/wagmi", () => ({
  get wagmiConfig() {
    return config.current;
  },
}));
vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN_ID: 100,
}));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

const WAD = 10n ** 18n;
const CHAIN_TIME = 1_900_000_000n;
const TRADE_WALLET: Address = "0x00000000000000000000000000000000000000c7";
const BATCHING: Answer = { capabilities: { "0x64": { atomic: { status: "ready" } } } };
const NOT_BATCHING: Answer = { capabilities: { "0x64": {} } };

/** An EIP-1193 provider of `owner` on `chainId`, answering wallet_getCapabilities as `answer` says. */
function provider(chainId: number, first: Answer) {
  const asked = { capabilities: 0 };
  const now = { answer: first };
  const request = async ({ method }: { method: string }): Promise<unknown> => {
    switch (method) {
      case "eth_chainId":
        return `0x${chainId.toString(16)}`;
      case "eth_accounts":
      case "eth_requestAccounts":
        return [owner];
      case "wallet_requestPermissions":
        return [{ parentCapability: "eth_accounts" }];
      case "wallet_getCapabilities": {
        asked.capabilities += 1;
        const { answer } = now;
        if (answer === "never") return new Promise(() => {});
        if ("code" in answer) throw Object.assign(new Error("Refused"), { code: answer.code });
        return answer.capabilities;
      }
      default:
        throw Object.assign(new Error(`Unexpected ${method}`), { code: 4200 });
    }
  };
  return { asked, now, wallet: { request, on: () => {}, removeListener: () => {} } };
}

const queryClientOf = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: STALE_TIME.structural } } });

let wagmi: ReturnType<typeof createConfig>;

function walletsOf(...wallets: { id: string; wallet: unknown }[]) {
  wagmi = createConfig({
    chains: [gnosis, mainnet],
    connectors: wallets.map(({ id, wallet }) =>
      injected({ target: () => ({ id, name: id, provider: wallet as never }) }),
    ),
    transports: {
      [gnosis.id]: custom({ request: async () => null }),
      [mainnet.id]: custom({ request: async () => null }),
    },
    storage: null,
  });
  config.current = wagmi;
  return wagmi;
}

async function connectWith(index: number, chainId: number = gnosis.id) {
  await connect(wagmi, { connector: wagmi.connectors[index]!, chainId });
}

beforeEach(async () => {
  walletsOf({ id: "test", wallet: provider(gnosis.id, NOT_BATCHING).wallet });
  await connectWith(0);
});

afterEach(async () => {
  await disconnect(wagmi);
});

type Pools = "to create" | "created, empty";

function marketOf(count: number, pools: Pools): SessionPools {
  const tokens = session(Array.from({ length: count }, (_, index) => branch(index + 1)));
  return {
    session: tokens,
    branches: tokens.branches.map(() =>
      pools === "to create"
        ? { up: { status: "missing" }, down: { status: "missing" } }
        : {
            up: { status: "empty", sqrtPriceX96: userSqrtPrice(5_000n, true), tickSpacing: 60 },
            down: { status: "empty", sqrtPriceX96: userSqrtPrice(5_000n, false), tickSpacing: 60 },
          },
    ),
  };
}

function seedFor(
  pools: SessionPools,
  {
    tradeWallet = false,
    stored,
    queryClient = queryClientOf(),
  }: { tradeWallet?: boolean; stored?: SeedInput; queryClient?: QueryClient } = {},
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <WagmiProvider config={wagmi} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
  return renderHook(
    () =>
      useLiquiditySeed({
        pools,
        owner,
        names: pools.branches.map((_, index) => `Candidate ${index + 1}`),
        balances: {
          branches: pools.branches.map(() => ({ outcome: 0n, up: 0n, down: 0n, invalid: 0n })),
          parentInvalid: 0n,
          collateral: 1_000n * WAD,
          native: 1_000n * WAD,
        },
        chainTime: CHAIN_TIME,
        closed: false,
        form: { total: "10", collateral: "sDAI", depths: [], prices: [], tradeWallet },
        tradeWallet: { data: { predicted: TRADE_WALLET, deployed: TRADE_WALLET }, error: null },
        stored,
      }),
    { wrapper },
  ).result;
}

const inputOf = (pools: SessionPools): SeedInput => ({
  session: pools.session,
  owner,
  total: 10n * WAD,
  collateral: "sDAI",
  chainTime: CHAIN_TIME,
  branches: pools.branches.map((branchPools) => ({ depth: 10n * WAD, upPriceBps: 5_000n, pools: branchPools })),
});

const signatures = (pools: SessionPools) => planSeed(inputOf(pools)).steps.length;

describe("useLiquiditySeed suggesting the trade wallet", () => {
  it("says the seed signs one by one at once when its pool creations overflow one atomic batch", () => {
    const pools = marketOf(3, "to create");
    expect(signatures(pools)).toBeGreaterThan(TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES);

    expect(seedFor(pools).current.tradeWalletNote).toBe("signs one by one");
  });

  it("does not suggest it for a seed at or under the threshold", () => {
    const pools = marketOf(2, "to create");
    expect(signatures(pools)).toBeLessThanOrEqual(TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES);

    expect(seedFor(pools).current.tradeWalletNote).toBeUndefined();
  });

  it("does not suggest it with the trade wallet ticked", () => {
    expect(seedFor(marketOf(3, "to create"), { tradeWallet: true }).current.tradeWalletNote).toBeUndefined();
  });

  it("does not suggest it for a held run, which already signs what it stored", () => {
    const pools = marketOf(3, "to create");

    expect(seedFor(pools, { stored: inputOf(pools) }).current.tradeWalletNote).toBeUndefined();
  });
});

describe("useLiquiditySeed reading the wallet's atomic batching for a seed that fits one batch", () => {
  const pools = marketOf(8, "created, empty");

  it("says it is checking while the wallet has not answered", async () => {
    walletsOf({ id: "test", wallet: provider(gnosis.id, "never").wallet });
    await connectWith(0);

    const seed = seedFor(pools);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(seed.current.tradeWalletNote).toBe("checking batching");
  });

  it("says the seed signs one by one when the wallet does not support wallet_getCapabilities", async () => {
    walletsOf({ id: "test", wallet: provider(gnosis.id, { code: 4200 }).wallet });
    await connectWith(0);

    const seed = seedFor(pools);

    await waitFor(() => expect(seed.current.tradeWalletNote).toBe("signs one by one"));
  });

  it("says the seed signs one by one when the wallet fails to answer, as the run then signs one by one", async () => {
    walletsOf({ id: "test", wallet: provider(gnosis.id, { code: -32603 }).wallet });
    await connectWith(0);

    const seed = seedFor(pools);

    await waitFor(() => expect(seed.current.tradeWalletNote).toBe("signs one by one"));
  });

  it("asks again on the next open after the wallet failed to answer, rather than keeping a cached answer", async () => {
    const flaky = provider(gnosis.id, { code: -32603 });
    walletsOf({ id: "test", wallet: flaky.wallet });
    await connectWith(0);
    const queryClient = queryClientOf();
    const first = seedFor(pools, { queryClient });
    await waitFor(() => expect(first.current.tradeWalletNote).toBe("signs one by one"));

    flaky.now.answer = BATCHING;
    const second = seedFor(pools, { queryClient });

    await waitFor(() => expect(second.current.tradeWalletNote).toBeUndefined());
    expect(flaky.asked.capabilities).toBe(2);
  });

  it.each([
    ["a string", "ready"],
    ["a list", [{ atomic: { status: "ready" } }]],
    ["a null chain entry", { "0x64": null }],
    ["an unknown atomic status", { "0x64": { atomic: { status: "READY" } } }],
  ])(
    "asks again on the next open after the wallet answered %s, rather than keeping it as a no",
    async (_, malformed) => {
      const recovering = provider(gnosis.id, { capabilities: malformed });
      walletsOf({ id: "test", wallet: recovering.wallet });
      await connectWith(0);
      const queryClient = queryClientOf();
      const first = seedFor(pools, { queryClient });
      await waitFor(() => expect(recovering.asked.capabilities).toBe(1));
      await waitFor(() => expect(first.current.tradeWalletNote).toBe("signs one by one"));

      recovering.now.answer = BATCHING;
      const second = seedFor(pools, { queryClient });

      await waitFor(() => expect(second.current.tradeWalletNote).toBeUndefined());
      expect(recovering.asked.capabilities).toBe(2);
    },
  );

  it(
    "drops the note once a wallet that failed to answer answers that it batches, while the popup stays open",
    async () => {
      const recovering = provider(gnosis.id, { code: 4100 });
      walletsOf({ id: "test", wallet: recovering.wallet });
      await connectWith(0);
      const seed = seedFor(pools);
      await waitFor(() => expect(seed.current.tradeWalletNote).toBe("signs one by one"));

      recovering.now.answer = BATCHING;

      await waitFor(() => expect(seed.current.tradeWalletNote).toBeUndefined(), {
        timeout: ATOMIC_BATCHING_REREAD_MS * 2,
      });
    },
    ATOMIC_BATCHING_REREAD_MS * 3,
  );

  it("reads a wallet connected on another chain, whose answer names the app's chain", async () => {
    walletsOf({ id: "test", wallet: provider(mainnet.id, BATCHING).wallet });
    await connectWith(0, mainnet.id);

    const seed = seedFor(pools);
    await waitFor(() => expect(seed.current.tradeWalletNote).not.toBe("checking batching"));

    expect(seed.current.tradeWalletNote).toBeUndefined();
  });

  it("asks a second connector of the same account again rather than reusing the first one's answer", async () => {
    const batching = provider(gnosis.id, BATCHING);
    const oneByOne = provider(gnosis.id, NOT_BATCHING);
    walletsOf({ id: "testA", wallet: batching.wallet }, { id: "testB", wallet: oneByOne.wallet });
    const queryClient = queryClientOf();
    await connectWith(0);
    const first = seedFor(pools, { queryClient });
    await waitFor(() => expect(batching.asked.capabilities).toBe(1));
    await waitFor(() => expect(first.current.tradeWalletNote).toBeUndefined());

    await disconnect(wagmi);
    await connectWith(1);
    const second = seedFor(pools, { queryClient });

    await waitFor(() => expect(second.current.tradeWalletNote).toBe("signs one by one"));
    expect(oneByOne.asked.capabilities).toBe(1);
  });
});

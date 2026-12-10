import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { connect, createConfig, custom, disconnect, injected } from "@wagmi/core";
import fc from "fast-check";
import type { Address } from "viem";
import { gnosis } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WagmiProvider } from "wagmi";

import { branch, owner, session, userSqrtPrice } from "../../flow/__tests__/support/session";
import type { LiquidityRun } from "../../hooks/useLiquidityRun";
import type { PoolState, SessionPools } from "../../types";
import { LiquidityDialog } from "../LiquidityDialog";

type Capabilities = { answer: unknown } | { refusal: number };

/** The connected wallet's EIP-1193 provider: one account on gnosis, answering wallet_getCapabilities as `wallet.state.capabilities` says. */
const wallet = vi.hoisted(() => {
  const state = {
    accounts: [] as string[],
    capabilities: { answer: {} } as { answer: unknown } | { refusal: number },
  };
  const request = async ({ method }: { method: string; params?: unknown }): Promise<unknown> => {
    switch (method) {
      case "eth_chainId":
        return "0x64";
      case "eth_accounts":
      case "eth_requestAccounts":
        return state.accounts;
      case "wallet_requestPermissions":
        return [{ parentCapability: "eth_accounts" }];
      case "wallet_getCapabilities":
        if ("refusal" in state.capabilities) {
          throw Object.assign(new Error("The wallet does not support this method."), {
            code: state.capabilities.refusal,
          });
        }
        return state.capabilities.answer;
      default:
        throw Object.assign(new Error(`Unexpected ${method}`), { code: 4200 });
    }
  };
  return { state, request, on: () => {}, removeListener: () => {} };
});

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

const PROPERTY_TIMEOUT_MS = 30_000;
const WAD = 10n ** 18n;
const CHAIN_TIME = 1_900_000_000n;
const TRADE_WALLET: Address = "0x00000000000000000000000000000000000000c7";

const NOT_BATCHING: [string, Capabilities][] = [
  ["reports no atomic capability", { answer: { "0x64": {} } }],
  ["reports atomic batching unsupported", { answer: { "0x64": { atomic: { status: "unsupported" } } } }],
  ["does not support wallet_getCapabilities", { refusal: 4200 }],
];

const BATCHING: [string, Capabilities][] = [
  ["reports atomic batching supported", { answer: { "0x64": { atomic: { status: "supported" } } } }],
  ["reports atomic batching ready", { answer: { "0x64": { atomic: { status: "ready" } } } }],
];

const IDLE_RUN: LiquidityRun = {
  progress: { stage: "idle", rows: [], signatures: { done: 0, total: 0 } },
  start: () => {},
  resume: () => {},
  retry: () => {},
  reset: () => {},
  discard: () => {},
  isRunning: false,
  isHeld: false,
};

let wagmi: ReturnType<typeof createConfig>;

beforeEach(async () => {
  wallet.state.accounts = [owner];
  wallet.state.capabilities = NOT_BATCHING[0]![1];
  wagmi = createConfig({
    chains: [gnosis],
    connectors: [injected({ target: () => ({ id: "test", name: "Test", provider: wallet as never }) })],
    transports: { [gnosis.id]: custom({ request: async () => null }) },
    storage: null,
  });
  config.current = wagmi;
  await connect(wagmi, { connector: wagmi.connectors[0]!, chainId: gnosis.id });
});

afterEach(async () => {
  await disconnect(wagmi);
});

type Pools = "to create" | "created, empty";

const poolOf = (pools: Pools, childIsToken0: boolean): PoolState =>
  pools === "to create"
    ? { status: "missing" }
    : { status: "empty", sqrtPriceX96: userSqrtPrice(5_000n, childIsToken0), tickSpacing: 60 };

function market(count: number, pools: Pools) {
  const tokens = session(Array.from({ length: count }, (_, index) => branch(index + 1)));
  const sessionPools: SessionPools = {
    session: tokens,
    branches: tokens.branches.map(() => ({ up: poolOf(pools, true), down: poolOf(pools, false) })),
  };
  return {
    names: tokens.branches.map((_, index) => `Candidate ${index + 1}`),
    pools: sessionPools,
    balances: {
      branches: tokens.branches.map(() => ({ outcome: 0n, up: 0n, down: 0n, invalid: 0n })),
      parentInvalid: 0n,
      collateral: 1_000n * WAD,
      native: 1_000n * WAD,
    },
  };
}

function Providers({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmi} reconnectOnMount={false}>
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}

/** Opens the popup with the props the market page passes, on a connected wallet that answers as `capabilities`. */
function openPopup({
  count,
  pools = "to create",
  capabilities,
}: {
  count: number;
  pools?: Pools;
  capabilities: Capabilities;
}) {
  wallet.state.capabilities = capabilities;
  const { names, pools: sessionPools, balances } = market(count, pools);
  const view = render(
    <Providers>
      <LiquidityDialog
        isOpen
        onClose={() => {}}
        names={names}
        pools={sessionPools}
        owner={owner}
        balances={balances}
        chainTime={CHAIN_TIME}
        closed={false}
        tradeWallet={{ data: { predicted: TRADE_WALLET, deployed: TRADE_WALLET }, error: null }}
        run={IDLE_RUN}
      />
    </Providers>,
  );
  const popup = screen.getByRole("dialog", { name: "Add liquidity" });
  fireEvent.change(within(popup).getByLabelText("Total"), { target: { value: "10" } });
  return { popup, unmount: view.unmount };
}

async function settle() {
  for (let pass = 0; pass < 10; pass += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  }
}

const tradeWalletBox = (popup: HTMLElement) => within(popup).getByRole("checkbox", { name: /trade wallet/i });

const namesTradeWallet = (element: Element) => /trade[\s-]*wallet/i.test(element.textContent ?? "");

function seen(element: Element) {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute("hidden") || node.hasAttribute("inert") || node.getAttribute("aria-hidden") === "true") {
      return false;
    }
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
  }
  return true;
}

/** The smallest elements whose visible text names the trade wallet, other than the checkbox's own label. */
function tradeWalletWarnings(popup: HTMLElement) {
  const box = tradeWalletBox(popup);
  return [...popup.querySelectorAll("*")].filter(
    (element) =>
      namesTradeWallet(element) &&
      ![...element.children].some(namesTradeWallet) &&
      !element.contains(box) &&
      seen(element),
  );
}

async function warnsAfterSettling(popup: HTMLElement) {
  await settle();
  return tradeWalletWarnings(popup).length > 0;
}

describe("A1: a from-wallet seed needing many signatures on a wallet without atomic batching", () => {
  it.each(NOT_BATCHING)(
    "A1: a three-branch market, 20 signatures, shows a warning naming the trade wallet on a wallet that %s",
    async (_, capabilities) => {
      const { popup } = openPopup({ count: 3, capabilities });

      expect(tradeWalletBox(popup)).not.toBeChecked();
      await waitFor(() => expect(tradeWalletWarnings(popup)).not.toEqual([]));
    },
  );

  it.each(NOT_BATCHING)(
    "A1: a two-branch market, 14 signatures, below the threshold, shows no such warning on a wallet that %s",
    async (_, capabilities) => {
      const { popup } = openPopup({ count: 2, capabilities });

      expect(tradeWalletBox(popup)).not.toBeChecked();
      await settle();
      expect(tradeWalletWarnings(popup)).toEqual([]);
    },
  );

  it("A1: a one-branch market, 8 signatures, shows no such warning", async () => {
    const { popup } = openPopup({ count: 1, capabilities: NOT_BATCHING[0]![1] });

    await settle();
    expect(tradeWalletWarnings(popup)).toEqual([]);
  });

  it(
    "A1: every market of three or more branches, 20 signatures or more, warns on a wallet without atomic batching",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 3, max: 12 }),
          fc.constantFrom(...NOT_BATCHING.map(([, capabilities]) => capabilities)),
          async (count, capabilities) => {
            const { popup, unmount } = openPopup({ count, capabilities });
            const warned = await warnsAfterSettling(popup);
            unmount();
            expect(warned).toBe(true);
          },
        ),
        { numRuns: 10 },
      );
    },
    PROPERTY_TIMEOUT_MS,
  );
});

describe("A2: no warning with the trade wallet ticked, or on a wallet that batches atomically", () => {
  it("A2: the warning a twenty-branch market shows goes once the trade wallet is ticked", async () => {
    const { popup } = openPopup({ count: 20, capabilities: NOT_BATCHING[0]![1] });
    await waitFor(() => expect(tradeWalletWarnings(popup)).not.toEqual([]));

    fireEvent.click(tradeWalletBox(popup));

    expect(tradeWalletBox(popup)).toBeChecked();
    await settle();
    expect(tradeWalletWarnings(popup)).toEqual([]);
  });

  it(
    "A2: no market size warns with the trade wallet ticked",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 24 }),
          fc.constantFrom(...NOT_BATCHING.map(([, capabilities]) => capabilities)),
          async (count, capabilities) => {
            const { popup, unmount } = openPopup({ count, capabilities });
            fireEvent.click(tradeWalletBox(popup));
            const warned = await warnsAfterSettling(popup);
            unmount();
            expect(warned).toBe(false);
          },
        ),
        { numRuns: 8 },
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it.each(BATCHING)(
    "A2: an eight-branch market whose seed fits one atomic batch shows no warning on a wallet that %s, and warns on one that does not batch",
    async (_, capabilities) => {
      const batching = openPopup({ count: 8, pools: "created, empty", capabilities });
      await settle();
      expect(tradeWalletWarnings(batching.popup)).toEqual([]);
      batching.unmount();

      const oneByOne = openPopup({ count: 8, pools: "created, empty", capabilities: NOT_BATCHING[0]![1] });
      await waitFor(() => expect(tradeWalletWarnings(oneByOne.popup)).not.toEqual([]));
    },
  );

  it(
    "A2: no market whose seed fits one atomic batch warns on a wallet that batches atomically",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 10 }),
          fc.constantFrom(...BATCHING.map(([, capabilities]) => capabilities)),
          async (count, capabilities) => {
            const { popup, unmount } = openPopup({ count, pools: "created, empty", capabilities });
            const warned = await warnsAfterSettling(popup);
            unmount();
            expect(warned).toBe(false);
          },
        ),
        { numRuns: 8 },
      );
    },
    PROPERTY_TIMEOUT_MS,
  );
});

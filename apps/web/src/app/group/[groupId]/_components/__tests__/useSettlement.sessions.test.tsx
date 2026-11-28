import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { getAddress, type Address } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchRealisedPnlInput } from "@/features/resolution/api/getRealisedPnl";
import type { RealisedPnlInput } from "@/features/resolution/utils/realisedPnl";

import { DEFAULT_CHAIN_ID } from "@/config/chains";

import { realisedPnlKeyPrefix, WAITING_REREAD_MS } from "@/app/market/[parentMarket]/_components/useTradeWalletRedeem";
import type { ParentResolution } from "@/types/sessionResolution";

import { settlementKey, useSettlement } from "../useSettlement";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/features/resolution/api/getRealisedPnl", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/resolution/api/getRealisedPnl")>()),
  fetchRealisedPnlInput: vi.fn(),
}));
const inputMock = vi.mocked(fetchRealisedPnlInput);

const WAD = 10n ** 18n;
const OWNER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1" as Address;
const SESSION = { sessionFactory: "0xfac7000000000000000000000000000000000001" as Address, sessionId: 13n };
const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n],
  payoutDenominator: 1n,
};

/** Two options and INVALID; option 0 won and has no child to wait on. */
const input = (overrides: Partial<RealisedPnlInput> = {}): RealisedPnlInput => ({
  account: "0xw",
  resolution: { parent: RESOLVED, children: {} },
  splits: [{ transactionHash: "0xs", amount: 10n * WAD }],
  holdings: { parent: [10n * WAD, 10n * WAD, 10n * WAD], children: {} },
  redeems: [],
  ...overrides,
});
const REDEEMED = input({
  holdings: { parent: [0n, 10n * WAD, 10n * WAD], children: {} },
  redeems: [
    { account: "0xw", childMarket_id: null, parentOutcomeIndex: 0n, payout: 10n * WAD, transactionHash: "0xr" },
  ],
});
const WAITING = input({
  resolution: {
    parent: RESOLVED,
    children: { 0: { deployed: true, market: "0x0000000000000000000000000000000000000c01", resolved: false } },
  },
  holdings: { parent: [0n, 0n, 0n], children: { 0: [WAD, 0n, 0n] } },
});

function renderSettlement(parent: ParentResolution | Error | undefined) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const hook = renderHook(({ parent: current }) => useSettlement(OWNER, SESSION, current), {
    wrapper,
    initialProps: { parent },
  });
  return { ...hook, queryClient };
}

const settle = (ms = 10) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  inputMock.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("useSettlement", () => {
  it("reads nothing until the parent resolves", async () => {
    inputMock.mockResolvedValue(input());
    const { rerender, result } = renderSettlement({ resolved: false });
    await settle();
    rerender({ parent: new Error("rpc") });
    await settle();

    expect(inputMock).not.toHaveBeenCalled();
    rerender({ parent: RESOLVED });
    await settle();
    expect(inputMock).toHaveBeenCalledWith({}, { chainId: DEFAULT_CHAIN_ID, owner: OWNER, ...SESSION });
    expect(result.current.data?.held).toBe(10n * WAD);
  });

  it("rereads with the session page's realised P&L, moving a redeem out of held and leaving P&L alone", async () => {
    inputMock.mockResolvedValue(input());
    const { result, queryClient } = renderSettlement(RESOLVED);
    await settle();
    const before = result.current.data!;

    inputMock.mockResolvedValue(REDEEMED);
    await act(() => queryClient.invalidateQueries({ queryKey: realisedPnlKeyPrefix }));
    await settle();

    expect(result.current.data?.held).toBe(0n);
    expect(result.current.data?.pnl.session.pnl).toBe(before.pnl.session.pnl);
  });

  it("rereads while an option waits for its own market, and stops once none does", async () => {
    inputMock.mockResolvedValue(WAITING);
    renderSettlement(RESOLVED);
    await settle();
    expect(inputMock).toHaveBeenCalledTimes(1);

    inputMock.mockResolvedValue(input());
    await settle(WAITING_REREAD_MS);
    expect(inputMock).toHaveBeenCalledTimes(2);
    await settle(WAITING_REREAD_MS * 3);
    expect(inputMock).toHaveBeenCalledTimes(2);
  });
});

describe("settlementKey", () => {
  it("is the same for a checksummed and a lowercase owner", () => {
    expect(getAddress(OWNER)).not.toBe(OWNER.toLowerCase());
    expect(settlementKey(getAddress(OWNER), SESSION)).toEqual(settlementKey(OWNER.toLowerCase() as Address, SESSION));
  });
});

import { StrictMode, type ReactNode } from "react";

import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { DEPLOYER } from "../../flow/__tests__/support/chainLogs";
import { useDraftStore } from "../../stores/draftStore";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { useGroupDeploy } from "../useGroupDeploy";

type Account = { address?: string; chainId?: number };
/** What the hook rendered with, and what the wallet holds now; wagmi's hook can lag the wallet. */
const wallet = vi.hoisted(() => ({ rendered: {} as Account, live: {} as Account }));

vi.mock("wagmi", () => ({ useAccount: () => wallet.rendered }));
vi.mock("@wagmi/core", () => ({ getAccount: () => wallet.live, sendTransaction: vi.fn() }));
vi.mock("@/lib/web3/wagmi", () => ({ wagmiConfig: {} }));
vi.mock("@/lib/web3/public-client", () => ({
  publicClient: { getBlock: async () => ({ timestamp: 1n }), getBlockNumber: async () => 1n },
}));
vi.mock("@kleros/kleros-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kleros/kleros-app")>()),
  useAtlasProvider: () => ({}),
}));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://gateway.test/ipfs" }));

const strict = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

beforeEach(() => {
  localStorage.clear();
  wallet.rendered = { address: DEPLOYER };
  wallet.live = { address: DEPLOYER };
  useDraftStore.setState({ draft: wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true }) });
});

describe("The group deploy /create holds", () => {
  it("answers a split after Strict Mode mounts it twice", async () => {
    const { result } = renderHook(() => useGroupDeploy(), { wrapper: strict });

    act(() => result.current.startSplit(partQuestions(2)));

    // No hero image was picked, so the freeze stops on it rather than doing nothing.
    await waitFor(() => expect(result.current.progress.failure?.message).toMatch(/hero image/));
  });

  it("checks the account connected when it signs, not the one it was built with", async () => {
    const { result } = renderHook(() => useGroupDeploy(), { wrapper: strict });
    wallet.live = {};

    act(() => result.current.startSplit(partQuestions(2)));

    await waitFor(() => expect(result.current.progress.failure?.message).toMatch(/Connect the wallet/));
  });

  it.each([
    { name: "wallet", account: { address: "0x0000000000000000000000000000000000000002" } },
    { name: "network", account: { address: DEPLOYER, chainId: 100 } },
  ])("releases the old driver when the $name changes", async ({ account }) => {
    const { result, rerender, unmount } = renderHook(() => useGroupDeploy(), { wrapper: strict });
    const previous = result.current.driver;
    const dispose = vi.spyOn(previous, "dispose");

    act(() => result.current.startSplit(partQuestions(2)));
    await waitFor(() => expect(result.current.progress.failure?.message).toMatch(/hero image/));

    rerender();
    expect(result.current.driver).toBe(previous);
    expect(dispose).not.toHaveBeenCalled();

    wallet.rendered = account;
    wallet.live = account;
    rerender();

    expect(dispose).toHaveBeenCalledOnce();
    expect(result.current.driver).not.toBe(previous);
    expect(result.current.progress.stage).toBe("idle");

    const disposeCurrent = vi.spyOn(result.current.driver, "dispose");
    unmount();
    expect(disposeCurrent).toHaveBeenCalledOnce();
  });

  it("releases a hidden page's driver and replaces it when restored from the back-forward cache", async () => {
    const { result, unmount } = renderHook(() => useGroupDeploy(), { wrapper: strict });
    const previous = result.current.driver;
    const dispose = vi.spyOn(previous, "dispose");

    act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false })));
    expect(result.current.driver).toBe(previous);

    act(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    expect(dispose).toHaveBeenCalledOnce();

    act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(result.current.driver).not.toBe(previous);

    act(() => result.current.startSplit(partQuestions(2)));
    await waitFor(() => expect(result.current.progress.failure?.message).toMatch(/hero image/));

    const disposeCurrent = vi.spyOn(result.current.driver, "dispose");
    unmount();
    expect(disposeCurrent).toHaveBeenCalledOnce();
    act(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    expect(disposeCurrent).toHaveBeenCalledOnce();
  });
});

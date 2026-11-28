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
});

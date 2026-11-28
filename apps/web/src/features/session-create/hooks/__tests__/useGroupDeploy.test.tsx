import { StrictMode, type ReactNode } from "react";

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { DEPLOYER } from "../../flow/__tests__/support/chainLogs";
import { useDraftStore } from "../../stores/draftStore";
import { setImageFile } from "../../stores/imageStore";
import { useSplitStore } from "../../stores/splitStore";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { useGroupDeploy } from "../useGroupDeploy";

type Account = { address?: string; chainId?: number };
const wallet = vi.hoisted(() => ({ live: {} as Account }));
const ipfs = vi.hoisted(() => ({ documents: [] as unknown[] }));

vi.mock("@wagmi/core", () => ({ getAccount: () => wallet.live, sendTransaction: vi.fn() }));
vi.mock("@/lib/web3/wagmi", () => ({ wagmiConfig: {} }));
vi.mock("@/lib/web3/public-client", () => ({
  publicClient: { getBlock: async () => ({ timestamp: 1n }), getBlockNumber: async () => 1n },
}));
vi.mock("@kleros/kleros-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kleros/kleros-app")>()),
  useAtlasProvider: () => ({}),
}));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn(async () => ({ Session: [], chain_metadata: [] })) }));
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://gateway.test/ipfs" }));
vi.mock("@/lib/atlas/ipfs", () => {
  const stored = new Map<string, unknown>();
  let next = 0;
  return {
    createMetadataUploader: () => ({
      uploadFile: async (file: File) => `/ipfs/Qm${file.name}${next++}`,
      uploadJson: async (_name: string, value: unknown) => {
        const uri = `/ipfs/QmDoc${next++}`;
        stored.set(uri, JSON.parse(JSON.stringify(value)));
        ipfs.documents.push(stored.get(uri));
        return uri;
      },
      readJson: async (uri: string) => stored.get(uri),
      isServed: async (uri: string) => stored.has(uri) || uri.startsWith("/ipfs/Qm"),
    }),
  };
});

const strict = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
const OVER_CAP = MAX_SESSION_OUTCOMES + 1;

beforeEach(() => {
  localStorage.clear();
  ipfs.documents.length = 0;
  wallet.live = { address: DEPLOYER };
  useDraftStore.setState({ draft: wideDraft(OVER_CAP, { multi: true }) });
  useSplitStore.getState().withdraw();
});

afterEach(() => setImageFile("hero", null));

const takeSplit = (questions: string[]) =>
  act(() => useSplitStore.getState().take(useDraftStore.getState().draft, questions));

describe("The group deploy /create holds", () => {
  it.each(["start", "retry"] as const)(
    "deploys the questions confirmed when %s is pressed again, not those of a failed start",
    async (press) => {
      const { result } = renderHook(() => useGroupDeploy(), { wrapper: strict });

      takeSplit(["Typo questoin 1?", "Question 2?"]);
      act(() => result.current.driver.start());
      // No hero image was picked, so the start stops before anything is uploaded.
      await waitFor(() => expect(result.current.progress.failure?.message).toMatch(/hero image/));
      expect(result.current.progress.members).toHaveLength(0);
      expect(ipfs.documents).toHaveLength(0);

      takeSplit(["Fixed question 1?", "Question 2?"]);
      setImageFile("hero", new File(["hero"], "hero.jpg", { type: "image/jpeg" }));
      await waitFor(() => expect(result.current.progress.busy).toBeFalsy());
      act(() => result.current.driver[press]());

      await waitFor(() =>
        expect(result.current.progress.members.map((m) => m.question)).toEqual(["Fixed question 1?", "Question 2?"]),
      );
    },
  );

  it("refuses a Deploy once the split is withdrawn, and uploads nothing", async () => {
    setImageFile("hero", new File(["hero"], "hero.jpg", { type: "image/jpeg" }));
    const { result } = renderHook(() => useGroupDeploy(), { wrapper: strict });

    takeSplit(partQuestions(2));
    act(() => useSplitStore.getState().withdraw());
    act(() => result.current.driver.start());

    await waitFor(() => expect(result.current.progress.failure?.message).toMatch(/Confirm the split again/));
    expect(ipfs.documents).toHaveLength(0);
  });

  it("checks the account connected when it prepares, not the one it was built with", async () => {
    setImageFile("hero", new File(["hero"], "hero.jpg", { type: "image/jpeg" }));
    const { result } = renderHook(() => useGroupDeploy(), { wrapper: strict });
    wallet.live = {};

    takeSplit(partQuestions(2));
    act(() => result.current.driver.start());

    await waitFor(() => expect(result.current.progress.failure?.message).toMatch(/Connect the wallet/));
  });

  it("keeps one driver across a wallet change and lets go of it on unmount", () => {
    const { result, rerender, unmount } = renderHook(() => useGroupDeploy(), { wrapper: strict });
    const first = result.current.driver;
    const dispose = vi.spyOn(first, "dispose");

    wallet.live = { address: "0x0000000000000000000000000000000000000002" };
    rerender();
    expect(result.current.driver).toBe(first);

    unmount();
    expect(dispose).toHaveBeenCalled();
  });
});

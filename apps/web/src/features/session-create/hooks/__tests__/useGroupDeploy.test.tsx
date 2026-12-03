import { StrictMode } from "react";

import { decodeState } from "@foresight/tx-orchestrator";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { GroupRecord } from "../../deploy/groupDeploy";
import { DEPLOYER, FACTORY } from "../../flow/__tests__/support/chainLogs";
import { useDraftStore } from "../../stores/draftStore";
import { setImageFile } from "../../stores/imageStore";
import { MAX_SESSION_OUTCOMES, splitVerdict } from "../../utils/splitDraft";
import { useGroupDeploy } from "../useGroupDeploy";

vi.mock("wagmi", () => ({ useAccount: () => ({ address: DEPLOYER, chainId: 100 }) }));
vi.mock("@kleros/kleros-app", () => ({
  Roles: {},
  useAtlasProvider: () => ({ uploadFile: () => Promise.reject(new Error("Atlas is offline.")) }),
}));
vi.mock("@wagmi/core", () => ({ sendTransaction: vi.fn() }));
vi.mock("@/lib/web3/wagmi", () => ({ wagmiConfig: {} }));
vi.mock("@/lib/web3/public-client", () => ({
  publicClient: { getBlockNumber: async () => 1n, getBlock: async () => ({ timestamp: 1_700_000_000n }) },
}));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://example.test/ipfs" }));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => FACTORY,
}));

const STORED = "foresight.session-group.session-create-group";
const draft = wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true });
const verdict = splitVerdict(draft);
const questions = partQuestions(verdict.kind === "split" ? verdict.parts : 0);

beforeEach(() => {
  localStorage.clear();
  useDraftStore.setState({ draft });
  setImageFile("hero", new File(["hero"], "hero.jpg", { type: "image/jpeg" }));
});

describe("The group deploy hook", () => {
  it("freezes the draft split under the confirmed questions before uploading, under a remounting dev tree", async () => {
    const { result } = renderHook(() => useGroupDeploy(), { wrapper: StrictMode });

    act(() => result.current.begin(questions));
    await waitFor(() => expect(result.current.progress.stage).toBe("halted"));

    expect(result.current.progress.failure?.message).toMatch(/Nothing was signed\.$/);
    const stored = decodeState<GroupRecord>(localStorage.getItem(STORED)!);
    expect(stored.parts.map((part) => part.draft.name)).toEqual(questions);
    expect(new Set(stored.parts.map((part) => part.group.key)).size).toBe(1);
    expect(stored.parts[0]?.group.key).toMatch(/^[0-9a-f]{32}$/);
    expect(stored.ctx.deployer).toBe(DEPLOYER);
  });

  it("forgets the stored group on reset", async () => {
    const { result } = renderHook(() => useGroupDeploy());

    act(() => result.current.begin(questions));
    await waitFor(() => expect(localStorage.getItem(STORED)).not.toBeNull());
    act(() => result.current.driver.reset());

    expect(localStorage.getItem(STORED)).toBeNull();
    expect(result.current.progress.stage).toBe("idle");
  });
});

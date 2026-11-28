import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { createGroupDeploy } from "../../deploy/groupDeploy";
import { LostImagesError } from "../../deploy/memberSources";
import { useDraftStore } from "../../stores/draftStore";
import { imageSlot, setImageFile } from "../../stores/imageStore";
import { splitDraft } from "../../utils/splitDraft";
import { useGroupDeploy } from "../useGroupDeploy";

type GroupArgs = Parameters<typeof createGroupDeploy>[0];

const seen = vi.hoisted(() => ({ args: undefined as unknown, lookup: async () => null }));

vi.mock("wagmi", () => ({ useAccount: () => ({ address: undefined, chainId: undefined }) }));
vi.mock("@kleros/kleros-app", () => ({ useAtlasProvider: () => ({}) }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("../useSessionDeploy", () => ({
  atlasUploader: () => ({}),
  deployCtx: vi.fn(),
  walletGateway: () => ({}),
}));
vi.mock("../../deploy/sessionLookup", () => ({ createIndexerSessionLookup: () => seen.lookup }));
vi.mock("../../deploy/groupDeploy", () => ({
  createGroupDeploy: (args: unknown) => {
    seen.args = args;
    const progress = { stage: "idle", members: [] };
    return {
      start: vi.fn(),
      retry: vi.fn(),
      reset: vi.fn(),
      dispose: vi.fn(),
      getProgress: () => progress,
      subscribe: () => () => {},
    };
  },
}));

const PORTRAIT = { id: "img-1", title: "Portrait", fileName: "portrait.jpg" };

afterEach(() => {
  setImageFile(imageSlot(PORTRAIT.id), null);
});

describe("The group deploy /create builds", () => {
  it("looks each member's session up in the indexer", () => {
    renderHook(() => useGroupDeploy());

    expect((seen.args as GroupArgs).findSession).toBe(seen.lookup);
  });

  it("stops once on a member whose images were lost, then deploys it without them", () => {
    const wide = wideDraft(41, { multi: true });
    const frozen = { ...wide, outcomes: wide.outcomes.map((o, i) => (i === 0 ? { ...o, images: [PORTRAIT] } : o)) };
    const part = splitDraft(frozen, { questions: partQuestions(2), groupKey: "key-a" })[0]!;
    useDraftStore.setState({ draft: wide });
    renderHook(() => useGroupDeploy());
    const { sources } = seen.args as GroupArgs;

    expect(() => sources(part, { hero: "/ipfs/QmHero" })).toThrow(LostImagesError);
    expect(sources(part, { hero: "/ipfs/QmHero" }).images.gallery).toEqual([]);
  });
});

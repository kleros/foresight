import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { partQuestions, wideDraft } from "@/features/session-create/__tests__/support/wideDraft";
import type { GroupDeployProgress } from "@/features/session-create/deploy/groupDeploy";
import type { SessionDeployProgress } from "@/features/session-create/deploy/types";
import { useDraftStore } from "@/features/session-create/stores/draftStore";
import { useSplitStore } from "@/features/session-create/stores/splitStore";
import { MAX_SESSION_OUTCOMES } from "@/features/session-create/utils/splitDraft";

import { CreateSessionWizard } from "../CreateSessionWizard";

const hooks = vi.hoisted(() => ({
  group: { stage: "idle", members: [] } as GroupDeployProgress,
  groupDriver: { start: vi.fn(), retry: vi.fn(), reset: vi.fn(), dispose: vi.fn(), sync: vi.fn() },
  driver: {
    start: vi.fn(),
    recover: vi.fn(),
    continueRecovered: vi.fn(),
    retry: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
  },
}));

const idle: SessionDeployProgress = {
  stage: "idle",
  mode: "atomic",
  batch: 1,
  batches: 1,
  parent: { state: "pending" },
  children: [],
  batchSteps: [],
};

vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://gateway.test/ipfs" }));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: undefined, chainId: undefined }) }));
vi.mock("@kleros/kleros-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kleros/kleros-app")>()),
  useAtlasProvider: () => ({ isVerified: true, roleRestrictions: [] }),
}));
vi.mock("@/components/auth/EnsureAuth", () => ({ default: () => null }));
vi.mock("@/components/wallet/ConnectWallet", () => ({ ConnectWallet: () => null }));
vi.mock("@/features/predict/run/ownership", () => ({ tabOwnership: () => undefined }));
vi.mock("@/features/session-create/hooks/useSessionDeploy", () => ({
  useSessionDeploy: () => ({
    driver: { ...hooks.driver, getProgress: () => idle, subscribe: () => () => {} },
    progress: idle,
  }),
}));
vi.mock("@/features/session-create/hooks/useGroupDeploy", () => ({
  useGroupDeploy: () => ({
    driver: { ...hooks.groupDriver, getProgress: () => hooks.group, subscribe: () => () => {} },
    progress: hooks.group,
  }),
}));

const STORED: GroupDeployProgress = {
  stage: "idle",
  members: [
    { state: "success", question: "Q1?", outcomes: 21 },
    { state: "pending", question: "Q2?", outcomes: 20 },
  ],
};

async function clearEverything() {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  await user.click(screen.getByRole("button", { name: "Reset draft" }));
  await user.click(screen.getByRole("button", { name: "Clear everything" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom lays nothing out, so it has no scrolling.
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  hooks.group = { stage: "idle", members: [] };
  useDraftStore.setState({ draft: wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true }) });
  useSplitStore.getState().withdraw();
});

describe("The wizard's Clear everything", () => {
  it("resets a stored group and withdraws the split along with the draft", async () => {
    hooks.group = STORED;
    useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2));
    render(<CreateSessionWizard />);

    await clearEverything();

    expect(hooks.groupDriver.reset).toHaveBeenCalledOnce();
    expect(hooks.driver.reset).toHaveBeenCalledOnce();
    expect(useSplitStore.getState().taken).toBeNull();
  });
});

describe("The wizard's Deploy step", () => {
  it("is marked done for a completed group, and not once the group has gone", () => {
    hooks.group = { ...STORED, stage: "complete", members: STORED.members.map((m) => ({ ...m, state: "success" })) };
    const { unmount } = render(<CreateSessionWizard />);
    expect(screen.getByText(/Deployed as 2 sessions/)).toBeInTheDocument();
    unmount();

    hooks.group = { stage: "idle", members: [] };
    render(<CreateSessionWizard />);
    expect(screen.queryByText(/Deployed as/)).toBeNull();
    expect(screen.getByRole("button", { name: "Deploy" })).toBeInTheDocument();
  });
});

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { GroupDeployDriver, GroupDeployProgress } from "../../deploy/groupDeploy";
import type { SessionDeployDriver, SessionDeployProgress } from "../../deploy/types";
import { DEPLOYER, FACTORY } from "../../flow/__tests__/support/chainLogs";
import { useDraftStore } from "../../stores/draftStore";
import { useSplitStore } from "../../stores/splitStore";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { DeployStep } from "../DeployStep";

const OVER = MAX_SESSION_OUTCOMES + 1;
const CTX = { chainId: 100, factory: FACTORY, deployer: DEPLOYER };
const ON_CHAIN = { address: DEPLOYER, chainId: 100 };

const single = (over: Partial<SessionDeployProgress> = {}): SessionDeployProgress => ({
  stage: "idle",
  mode: "atomic",
  batch: 1,
  batches: 1,
  parent: { state: "pending" },
  children: [],
  batchSteps: [],
  ...over,
});

const members = (states: Array<"success" | "pending" | "error">) =>
  states.map((state, i) => ({ state, question: `Q${i + 1}?`, outcomes: 14 }));

function stubs() {
  const driver: SessionDeployDriver = {
    start: vi.fn(),
    recover: vi.fn(),
    continueRecovered: vi.fn(),
    retry: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
    getProgress: () => single(),
    subscribe: () => () => {},
  };
  const groupDriver: GroupDeployDriver = {
    start: vi.fn(),
    retry: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
    sync: vi.fn(),
    getProgress: () => ({ stage: "idle", members: [] }),
    subscribe: () => () => {},
  };
  return { driver, groupDriver };
}

function renderStep(args: {
  progress?: SessionDeployProgress;
  group: GroupDeployProgress;
  signedIn?: boolean;
  walletConnected?: boolean;
  wallet?: { address?: string; chainId?: number };
}) {
  const { driver, groupDriver } = stubs();
  const view = render(
    <DeployStep
      assessment={draftAssessment()}
      active
      walletConnected={args.walletConnected ?? true}
      walletSlot={null}
      signedIn={args.signedIn ?? true}
      signInSlot={<span>sign-in-slot</span>}
      progress={args.progress ?? single()}
      driver={driver}
      gateway="https://gateway.test/ipfs"
      group={{ driver: groupDriver, progress: args.group }}
      wallet={args.wallet ?? ON_CHAIN}
    />,
  );
  return { driver, groupDriver, view };
}

const button = (name: string) => screen.queryByRole("button", { name });
const enabled = (name: string) => {
  const found = button(name);
  if (!found) return "absent";
  return found.hasAttribute("disabled") || found.getAttribute("aria-disabled") === "true" ? "disabled" : "enabled";
};

const CONTROLS = ["Deploy", "Continue", "Try again", "Start over", "Reset"] as const;
type Controls = Partial<Record<(typeof CONTROLS)[number], "enabled" | "disabled">>;

beforeEach(() => {
  localStorage.clear();
  useDraftStore.setState({ draft: wideDraft(OVER, { multi: true }) });
  useSplitStore.getState().withdraw();
});

describe("The deploy step's controls, by subject", () => {
  it.each<{
    name: string;
    split?: boolean;
    draft?: number;
    multi?: boolean;
    args: Parameters<typeof renderStep>[0];
    controls: Controls;
    gate?: boolean;
  }>([
    {
      name: "a draft that fits",
      draft: 10,
      args: { group: { stage: "idle", members: [] } },
      controls: { Deploy: "enabled" },
    },
    {
      name: "a single-winner draft over the cap",
      multi: false,
      args: { group: { stage: "idle", members: [] } },
      controls: { Deploy: "disabled" },
    },
    {
      name: "a split not yet confirmed",
      args: { group: { stage: "idle", members: [] } },
      controls: { Deploy: "disabled" },
    },
    {
      name: "a confirmed split",
      split: true,
      args: { group: { stage: "idle", members: [] } },
      controls: { Deploy: "enabled" },
    },
    {
      name: "a single run that stopped",
      args: {
        progress: single({ stage: "halted", failure: { message: "rejected", retryable: true } }),
        group: { stage: "idle", members: [] },
      },
      controls: { "Try again": "enabled" },
    },
    {
      name: "a group stopped at member 3",
      args: {
        group: {
          stage: "halted",
          members: members(["success", "success", "error"]),
          failure: { message: "no", retryable: true },
          ctx: CTX,
        },
      },
      controls: { "Try again": "enabled", "Start over": "enabled" },
    },
    {
      name: "a group holding a member past a lost prompt",
      args: {
        group: {
          stage: "halted",
          members: members(["success", "error", "pending"]),
          failure: { message: "Reject that prompt", retryable: true },
          held: "unknown",
          ctx: CTX,
        },
      },
      controls: { Continue: "enabled", "Start over": "enabled" },
    },
    {
      name: "a group that cannot continue",
      args: {
        group: {
          stage: "halted",
          members: members(["success", "pending", "pending"]),
          failure: { message: "reverted", retryable: false },
          ctx: CTX,
        },
      },
      controls: { "Start over": "enabled" },
    },
    {
      name: "a stored group read after a reload",
      args: { group: { stage: "idle", members: members(["success", "pending", "pending"]), ctx: CTX } },
      controls: { Continue: "enabled", "Start over": "enabled" },
    },
    {
      name: "a stored group with no wallet connected",
      args: {
        walletConnected: false,
        wallet: {},
        group: { stage: "idle", members: members(["success", "pending", "pending"]), ctx: CTX },
      },
      controls: { Continue: "disabled", "Start over": "enabled" },
    },
    {
      name: "a stored group with another wallet connected",
      args: {
        wallet: { address: "0x0000000000000000000000000000000000000002", chainId: 100 },
        group: {
          stage: "halted",
          members: members(["success", "error", "pending"]),
          failure: { message: "x", retryable: true },
          ctx: CTX,
        },
      },
      controls: { "Try again": "disabled", "Start over": "enabled" },
    },
    {
      name: "a completed group",
      args: { group: { stage: "complete", members: members(["success", "success", "success"]), ctx: CTX } },
      controls: { Reset: "enabled" },
    },
    {
      name: "a completed group after a reload, whose run storage cleared",
      args: { group: { stage: "idle", members: [] } },
      controls: { Deploy: "disabled" },
    },
    {
      name: "a group whose start failed before any member, signed out",
      split: true,
      args: {
        signedIn: false,
        group: { stage: "halted", members: [], failure: { message: "Upload refused.", retryable: false } },
      },
      controls: { Deploy: "disabled" },
      gate: true,
    },
    {
      name: "a stored group, signed out",
      args: {
        signedIn: false,
        group: { stage: "idle", members: members(["success", "pending", "pending"]), ctx: CTX },
      },
      controls: { Continue: "enabled", "Start over": "enabled" },
      gate: false,
    },
  ])("offers what $name allows, and nothing else", ({ split, draft, multi, args, controls, gate }) => {
    if (draft !== undefined || multi !== undefined) {
      useDraftStore.setState({ draft: wideDraft(draft ?? OVER, { multi: multi ?? true }) });
    }
    if (split) useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2));
    renderStep(args);

    for (const control of CONTROLS)
      expect([control, enabled(control)]).toEqual([control, controls[control] ?? "absent"]);
    if (gate !== undefined) expect(screen.queryByText("Sign in to continue.") !== null).toBe(gate);
  });

  it("deploys the confirmed split through the group, and never the single run", async () => {
    useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2));
    const { driver, groupDriver } = renderStep({ group: { stage: "idle", members: [] } });

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));

    expect(groupDriver.start).toHaveBeenCalledOnce();
    expect(driver.start).not.toHaveBeenCalled();
  });

  it("holds Deploy back again after an outcome edit or a question edit withdraws the split", () => {
    // Still a split after one outcome goes, but into different parts.
    useDraftStore.setState({ draft: wideDraft(OVER + 1, { multi: true }) });
    useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2));
    renderStep({ group: { stage: "idle", members: [] } });
    expect(enabled("Deploy")).toBe("enabled");

    act(() => useDraftStore.getState().removeOutcome(useDraftStore.getState().draft.outcomes[0]!.id));
    expect(enabled("Deploy")).toBe("disabled");

    act(() => useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2)));
    expect(enabled("Deploy")).toBe("enabled");
    act(() => useSplitStore.getState().withdraw());
    expect(enabled("Deploy")).toBe("disabled");
  });

  it("shows a failed start under Deploy, with no Try again", () => {
    useSplitStore.getState().take(useDraftStore.getState().draft, partQuestions(2));
    renderStep({ group: { stage: "halted", members: [], failure: { message: "Upload refused.", retryable: false } } });

    expect(screen.getByRole("alert")).toHaveTextContent("Upload refused.");
    expect(button("Try again")).toBeNull();
    expect(enabled("Deploy")).toBe("enabled");
  });

  it("says when another tab holds the group", () => {
    renderStep({ group: { stage: "idle", members: members(["success", "pending"]), ctx: CTX, elsewhere: true } });
    expect(screen.getByText(/Another tab is deploying this group/)).toBeInTheDocument();
  });
});

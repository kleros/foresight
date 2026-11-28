import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { GroupDeployDriver, GroupDeployProgress } from "../../deploy/groupDeploy";
import type { SessionDeployDriver, SessionDeployProgress } from "../../deploy/types";
import { useDraftStore } from "../../stores/draftStore";
import { useSplitStore } from "../../stores/splitStore";
import { MAX_SESSION_OUTCOMES, type SplitOfferVariant } from "../../utils/splitDraft";
import { DeployStep } from "../DeployStep";
import { ParentMarketStep } from "../ParentMarketStep";

const switchState = vi.hoisted(() => ({ variant: "inline" as SplitOfferVariant }));

vi.mock("../../utils/splitDraft", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../utils/splitDraft")>();
  return {
    ...actual,
    get SPLIT_OFFER_VARIANT() {
      return switchState.variant;
    },
  };
});

const PART_FIELD = /part \d+/i;
const NOW = new Date(Date.UTC(2026, 10, 28, 12));
const OVER_CAP = MAX_SESSION_OUTCOMES + 1;

const idle: SessionDeployProgress = {
  stage: "idle",
  mode: "phased",
  batch: 1,
  batches: 1,
  parent: { state: "pending" },
  children: [],
  batchSteps: [],
};

const singleDriver = (): SessionDeployDriver => ({
  start: vi.fn(),
  recover: vi.fn(),
  continueRecovered: vi.fn(),
  retry: vi.fn(),
  reset: vi.fn(),
  dispose: vi.fn(),
  getProgress: () => idle,
  subscribe: () => () => {},
});

const groupDriver = (): GroupDeployDriver => ({
  start: vi.fn(),
  retry: vi.fn(),
  reset: vi.fn(),
  dispose: vi.fn(),
  getProgress: () => ({ stage: "idle", members: [] }),
  subscribe: () => () => {},
});

function renderDeploy(opts: { group?: GroupDeployProgress; walletConnected?: boolean } = {}) {
  const group = { driver: groupDriver(), progress: opts.group ?? { stage: "idle", members: [] }, startSplit: vi.fn() };
  const single = singleDriver();
  render(
    <DeployStep
      assessment={draftAssessment()}
      active
      walletConnected={opts.walletConnected ?? true}
      walletSlot={null}
      signedIn
      signInSlot={null}
      progress={idle}
      driver={single}
      gateway="https://gateway.test/ipfs"
      group={group}
    />,
  );
  return { group, single };
}

async function confirmInline(parts = 2) {
  render(<ParentMarketStep assessment={draftAssessment()} active now={NOW} zone="UTC" />);
  const questions = partQuestions(parts);
  const fields = screen.getAllByRole("textbox", { name: PART_FIELD });
  for (const [i, field] of fields.entries()) await userEvent.type(field, questions[i]!);
  await userEvent.click(screen.getByRole("button", { name: /split/i }));
  return questions;
}

beforeEach(() => {
  localStorage.clear();
  useDraftStore.getState().resetDraft();
  useSplitStore.getState().withdraw();
  useDraftStore.setState({ draft: wideDraft(OVER_CAP, { multi: true }) });
});

describe("A split confirmed inline", () => {
  beforeEach(() => {
    switchState.variant = "inline";
  });

  it("deploys the confirmed questions as a group", async () => {
    const questions = await confirmInline();
    const { group, single } = renderDeploy();

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));

    expect(group.startSplit).toHaveBeenCalledWith(questions);
    expect(single.start).not.toHaveBeenCalled();
  });

  it("is withdrawn when one of its questions is edited", async () => {
    await confirmInline();
    await userEvent.type(screen.getAllByRole("textbox", { name: PART_FIELD })[0]!, "!");
    renderDeploy();

    expect(screen.getByRole("button", { name: "Deploy" })).toBeDisabled();
  });

  it.each([
    ["an outcome moves to another part", () => useDraftStore.getState().moveOutcome("o0", OVER_CAP - 1)],
    [
      "the draft leaves and re-enters multi-select",
      () => {
        useDraftStore.getState().setDraftField("multi", false);
        useDraftStore.getState().setDraftField("multi", true);
      },
    ],
    ["an outcome is removed and another added", () => useDraftStore.getState().removeOutcome("o40")],
  ])("is no longer armed once %s", async (_, change) => {
    await confirmInline();
    act(() => change());
    if (useDraftStore.getState().draft.outcomes.length === MAX_SESSION_OUTCOMES) {
      act(() => useDraftStore.getState().addOutcome());
    }
    const { group } = renderDeploy();

    await userEvent.setup({ pointerEventsCheck: 0 }).click(screen.getByRole("button", { name: "Deploy" }));

    expect(screen.getByRole("button", { name: "Deploy" })).toBeDisabled();
    expect(group.startSplit).not.toHaveBeenCalled();
  });
});

describe("A split confirmed in the dialog", () => {
  beforeEach(() => {
    switchState.variant = "dialog";
  });

  it("deploys the questions typed into it", async () => {
    const { group } = renderDeploy();
    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));
    const questions = partQuestions(2);
    const fields = screen.getAllByRole("textbox", { name: PART_FIELD });
    for (const [i, field] of fields.entries()) await userEvent.type(field, questions[i]!);
    await userEvent.click(screen.getByRole("button", { name: /split/i }));

    expect(group.startSplit).toHaveBeenCalledWith(questions);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("The group panel", () => {
  it("shows a failure that stopped the group before any member existed", () => {
    renderDeploy({
      group: { stage: "halted", members: [], failure: { message: "QuotaExceededError", retryable: true } },
    });

    expect(screen.getByText("QuotaExceededError")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Deploy" })).toBeNull();
  });

  it("holds Continue and Try again back while no wallet is connected", () => {
    const member = (state: "success" | "pending") => ({ state, question: "Which?", outcomes: 21 });
    renderDeploy({
      walletConnected: false,
      group: {
        stage: "halted",
        members: [member("success"), member("pending")],
        failure: { message: "Stopped", retryable: true },
      },
    });

    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
  });

  it("offers a stored group back with Continue, held while no wallet is connected", () => {
    const member = (state: "success" | "pending") => ({ state, question: "Which?", outcomes: 21 });
    renderDeploy({ walletConnected: false, group: { stage: "idle", members: [member("success"), member("pending")] } });

    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Deploy" })).toBeNull();
  });
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { GroupDeployDriver, GroupDeployProgress } from "../../deploy/groupDeploy";
import type { SessionDeployDriver, SessionDeployProgress } from "../../deploy/types";
import { batchCount, deployMode } from "../../flow/params";
import { useDraftStore } from "../../stores/draftStore";
import { useSplitStore } from "../../stores/splitStore";
import { MAX_SESSION_OUTCOMES, splitVerdict, type SplitOfferVariant } from "../../utils/splitDraft";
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

const OVER_CAP = MAX_SESSION_OUTCOMES + 1;
const parts = () => {
  const verdict = splitVerdict(wideDraft(OVER_CAP, { multi: true }));
  return verdict.kind === "split" ? verdict.parts : 0;
};

const idle: SessionDeployProgress = {
  stage: "idle",
  mode: deployMode(OVER_CAP),
  batch: 1,
  batches: batchCount(OVER_CAP),
  parent: { state: "pending" },
  children: [],
  batchSteps: [],
};

const stubDriver = (): SessionDeployDriver => ({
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
  getProgress: vi.fn(),
  subscribe: () => () => {},
});

const groupProgress = (stage: GroupDeployProgress["stage"]): GroupDeployProgress => ({
  stage,
  members: [
    { state: "success", question: "Which director, shortlist 1?", outcomes: 21 },
    { state: "pending", question: "Which director, shortlist 2?", outcomes: 20 },
  ],
  uploading: false,
  sent: true,
  opened: 1,
  ...(stage === "halted" ? { halt: { kind: "stopped" as const, member: 1, message: "Session 2: declined." } } : {}),
});

function renderStep(stage: GroupDeployProgress["stage"] = "idle") {
  const driver = stubDriver();
  const group = groupDriver();
  const onDeployGroup = vi.fn();
  render(
    <DeployStep
      assessment={draftAssessment()}
      active
      walletConnected
      walletSlot={null}
      signedIn
      signInSlot={null}
      progress={idle}
      driver={driver}
      gateway="https://gateway.test/ipfs"
      group={{ progress: groupProgress(stage), driver: group }}
      onDeployGroup={onDeployGroup}
    />,
  );
  return { driver, group, onDeployGroup };
}

beforeEach(() => {
  localStorage.clear();
  useDraftStore.getState().resetDraft();
  useSplitStore.getState().clear();
  useDraftStore.setState({ draft: wideDraft(OVER_CAP, { multi: true }) });
});

describe("Deploying a multi-select draft over the cap, with the inline notice", () => {
  beforeEach(() => {
    switchState.variant = "inline";
  });

  it("holds the button back until the split is confirmed, then deploys the group under its questions", async () => {
    const questions = partQuestions(parts());
    const { driver, onDeployGroup } = renderStep();
    expect(screen.getByRole("button", { name: "Deploy" })).toBeDisabled();

    useSplitStore.getState().confirm(questions, useDraftStore.getState().draft);
    await userEvent.click(await screen.findByRole("button", { name: "Deploy" }));

    expect(onDeployGroup).toHaveBeenCalledWith(questions);
    expect(driver.start).not.toHaveBeenCalled();
  });

  it("requires confirmation again when a removal moves outcomes between the same number of parts", async () => {
    const count = MAX_SESSION_OUTCOMES * 2 - 1;
    useDraftStore.setState({ draft: wideDraft(count, { multi: true }) });
    const { driver, onDeployGroup } = renderStep();
    const draftStep = within(
      render(<ParentMarketStep assessment={draftAssessment()} active now={new Date()} zone="UTC" />).container,
    );
    const questions = partQuestions(2);
    for (const [i, field] of draftStep.getAllByRole("textbox", { name: /part \d+/i }).entries()) {
      fireEvent.change(field, { target: { value: questions[i] } });
    }
    await userEvent.click(draftStep.getByRole("button", { name: "Split into 2 sessions" }));
    expect(screen.getByText(/Split confirmed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deploy" })).toBeEnabled();
    expect(
      draftStep.getByText(
        `Part 1: ${MAX_SESSION_OUTCOMES} outcomes, Director 0 to Director ${MAX_SESSION_OUTCOMES - 1}`,
      ),
    ).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole("button", { name: "Remove outcome" })[count - 9]!);

    expect(
      draftStep.getByText(
        `Part 1: ${MAX_SESSION_OUTCOMES - 1} outcomes, Director 0 to Director ${MAX_SESSION_OUTCOMES - 2}`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deploy" })).toBeDisabled();
    expect(screen.queryByText(/Split confirmed/)).not.toBeInTheDocument();
    expect(screen.getByText("Draft changed. Review the split and confirm it again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));
    expect(onDeployGroup).not.toHaveBeenCalled();
    expect(driver.start).not.toHaveBeenCalled();

    await userEvent.click(draftStep.getByRole("button", { name: "Split into 2 sessions" }));
    expect(screen.getByText(/Split confirmed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));
    expect(onDeployGroup).toHaveBeenCalledWith(questions);
  });

  it.each([
    { edit: "changing the title", change: () => useDraftStore.getState().setDraftField("title", "Another title") },
    {
      edit: "changing the template",
      change: () => useDraftStore.getState().setDraftField("template", "How far will {outcome} go?"),
    },
    { edit: "recolouring an outcome", change: () => useDraftStore.getState().patchOutcome("o0", { color: "#123456" }) },
  ])("keeps the confirmation after $edit, which moves no outcome between parts", async ({ change }) => {
    useSplitStore.getState().confirm(partQuestions(parts()), useDraftStore.getState().draft);
    renderStep();

    act(change);

    expect(screen.getByRole("button", { name: "Deploy" })).toBeEnabled();
  });

  it("offers the split in the deploy step itself, and deploys once it is confirmed there", async () => {
    const { onDeployGroup } = renderStep();
    expect(screen.getByRole("button", { name: "Deploy" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: `Split into ${parts()} sessions` }));
    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));

    expect(onDeployGroup).toHaveBeenCalledTimes(1);
  });

  it.each([
    { edit: "reordering outcomes", change: () => useDraftStore.getState().moveOutcome("o0", OVER_CAP - 1) },
    {
      edit: "renaming an outcome",
      change: () => useDraftStore.getState().patchOutcome("o0", { label: "New director" }),
    },
    { edit: "changing the decision", change: () => useDraftStore.getState().setDraftField("name", "Who qualifies?") },
  ])("requires confirmation after $edit without changing the outcome count", async ({ change }) => {
    useSplitStore.getState().confirm(partQuestions(parts()), useDraftStore.getState().draft);
    const { onDeployGroup } = renderStep();
    expect(screen.getByRole("button", { name: "Deploy" })).toBeEnabled();

    act(change);

    expect(screen.getByRole("button", { name: "Deploy" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));
    expect(onDeployGroup).not.toHaveBeenCalled();
  });
});

describe("Deploying a multi-select draft over the cap, with the confirm dialog", () => {
  beforeEach(() => {
    switchState.variant = "dialog";
  });

  it("deploys the group under the questions the dialog confirms, never as one session", async () => {
    const { driver, onDeployGroup } = renderStep();

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));
    const dialog = within(screen.getByRole("dialog"));
    const questions = partQuestions(parts());
    for (const [i, field] of dialog.getAllByRole("textbox", { name: /part \d+/i }).entries()) {
      await userEvent.clear(field);
      await userEvent.type(field, questions[i]!);
    }
    await userEvent.click(dialog.getByRole("button", { name: /split/i }));

    expect(onDeployGroup).toHaveBeenCalledWith(questions);
    expect(driver.start).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("A group under way", () => {
  it("takes the deploy step's place, with its own controls", async () => {
    const { group } = renderStep("halted");

    expect(screen.queryByRole("button", { name: "Deploy" })).toBeNull();
    expect(screen.getByText("Session 2: declined.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(group.retry).toHaveBeenCalledTimes(1);
  });
});

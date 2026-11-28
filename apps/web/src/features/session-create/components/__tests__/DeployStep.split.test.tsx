import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { GroupDeployDriver, GroupDeployProgress } from "../../deploy/groupDeploy";
import type { SessionDeployDriver, SessionDeployProgress } from "../../deploy/types";
import { useDraftStore } from "../../stores/draftStore";
import { MAX_SESSION_OUTCOMES, type SplitOfferVariant } from "../../utils/splitDraft";
import { DeployStep } from "../DeployStep";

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
const QUESTIONS = partQuestions(2);

const idle: SessionDeployProgress = {
  stage: "idle",
  mode: "phased",
  batch: 1,
  batches: 1,
  parent: { state: "pending" },
  children: [],
  batchSteps: [],
};

const sessionDriver = (): SessionDeployDriver => ({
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

function renderStep(props: Partial<Parameters<typeof DeployStep>[0]> = {}) {
  const driver = sessionDriver();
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
      {...props}
    />,
  );
  return driver;
}

beforeEach(() => {
  localStorage.clear();
  useDraftStore.setState({ draft: wideDraft(OVER_CAP, { multi: true }) });
});

describe("Deploying a split draft", () => {
  it("holds the deploy back until the split is taken in the draft step, inline", () => {
    switchState.variant = "inline";
    renderStep({ onSplitDeploy: vi.fn() });

    expect(screen.getByRole("button", { name: "Deploy" })).toBeDisabled();
    expect(screen.getByText(/take the split in step 1/i)).toBeInTheDocument();
  });

  it("deploys the split taken in the draft step as a group, inline", async () => {
    switchState.variant = "inline";
    const onSplitDeploy = vi.fn();
    const driver = renderStep({ splitQuestions: QUESTIONS, onSplitDeploy });

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));

    expect(onSplitDeploy).toHaveBeenCalledWith(QUESTIONS);
    expect(driver.start).not.toHaveBeenCalled();
  });

  it("deploys the questions confirmed in the dialog as a group, and closes it", async () => {
    switchState.variant = "dialog";
    const onSplitDeploy = vi.fn();
    const driver = renderStep({ onSplitDeploy });

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));
    const dialog = within(screen.getByRole("dialog"));
    for (const [i, field] of dialog.getAllByRole("textbox", { name: /part \d+/i }).entries()) {
      await userEvent.type(field, QUESTIONS[i]!);
    }
    await userEvent.click(dialog.getByRole("button", { name: /split/i }));

    expect(onSplitDeploy).toHaveBeenCalledWith(QUESTIONS);
    expect(driver.start).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("A part question", () => {
  it("cannot be confirmed when it would break the oracle question", async () => {
    switchState.variant = "dialog";
    const onSplitDeploy = vi.fn();
    renderStep({ onSplitDeploy });

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));
    const dialog = within(screen.getByRole("dialog"));
    const [first, second] = dialog.getAllByRole("textbox", { name: /part \d+/i });
    await userEvent.type(first!, 'Which "director"?');
    await userEvent.type(second!, QUESTIONS[1]!);

    expect(dialog.getByRole("button", { name: /split/i })).toBeDisabled();
    expect(dialog.getByText(/quote or a backslash/i)).toBeInTheDocument();
  });
});

describe("A group being deployed", () => {
  const halted: GroupDeployProgress = {
    stage: "halted",
    members: [
      { state: "success", question: QUESTIONS[0]! },
      { state: "error", question: QUESTIONS[1]! },
    ],
    failure: { message: "User rejected the request.", retryable: true },
  };

  it("shows each member in place of the single deploy, and signs the stopped one again", async () => {
    const driver = groupDriver();
    renderStep({ group: { progress: halted, driver } });

    expect(screen.queryByRole("button", { name: "Deploy" })).toBeNull();
    expect(screen.getByText(`Session 1: ${QUESTIONS[0]}`)).toBeInTheDocument();
    expect(screen.getByText(`Session 2: ${QUESTIONS[1]}`)).toBeInTheDocument();
    expect(screen.getByText("User rejected the request.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(driver.retry).toHaveBeenCalledTimes(1);
  });

  it("offers a stored group back after a reload", async () => {
    const driver = groupDriver();
    renderStep({ group: { progress: { ...halted, stage: "idle", failure: undefined }, driver } });

    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(driver.start).toHaveBeenCalledTimes(1);
  });
});

describe("A group held back", () => {
  const stopped: GroupDeployProgress = {
    stage: "halted",
    members: [
      { state: "success", question: QUESTIONS[0]! },
      { state: "error", question: QUESTIONS[1]! },
    ],
    failure: { message: "User rejected the request.", retryable: true },
  };

  it("offers neither Continue nor Try again while no wallet is connected", () => {
    const driver = groupDriver();
    renderStep({
      walletConnected: false,
      group: { progress: { ...stopped, stage: "idle", failure: undefined }, driver },
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("does not sign the stopped member again while signed out", () => {
    const driver = groupDriver();
    renderStep({ signedIn: false, group: { progress: stopped, driver } });
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
  });

  it("says why a split that could not be stored did not deploy, beside the Deploy button", () => {
    switchState.variant = "inline";
    const driver = groupDriver();
    const failed: GroupDeployProgress = {
      stage: "halted",
      members: [],
      failure: { message: "The split partition cannot be stored.", retryable: true },
    };
    renderStep({ splitQuestions: QUESTIONS, onSplitDeploy: vi.fn(), group: { progress: failed, driver } });

    expect(screen.getByRole("button", { name: "Deploy" })).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent("The split partition cannot be stored.");
  });
});

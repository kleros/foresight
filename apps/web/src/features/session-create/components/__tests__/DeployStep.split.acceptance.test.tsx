import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { SessionDeployDriver, SessionDeployProgress } from "../../deploy/types";
import { batchCount, deployMode } from "../../flow/params";
import { useDraftStore } from "../../stores/draftStore";
import { useSplitStore } from "../../stores/splitStore";
import { MAX_SESSION_OUTCOMES, splitVerdict, type SplitOfferVariant } from "../../utils/splitDraft";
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

const PART_FIELD = /part \d+/i;
/** Two parts, and still two parts after one outcome is removed. */
const COUNT = MAX_SESSION_OUTCOMES * 2 - 1;

const partsOf = (count: number) => {
  const verdict = splitVerdict(wideDraft(count, { multi: true }));
  if (verdict.kind !== "split") throw new Error(`expected a split for ${count} outcomes`);
  return verdict.parts;
};

const idle: SessionDeployProgress = {
  stage: "idle",
  mode: deployMode(COUNT),
  batch: 1,
  batches: batchCount(COUNT),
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

function renderStep() {
  const onDeployGroup = vi.fn();
  const driver = stubDriver();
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
      group={{
        progress: { stage: "idle", members: [], uploading: false, sent: false, opened: 0 },
        driver: {
          start: vi.fn(),
          retry: vi.fn(),
          reset: vi.fn(),
          dispose: vi.fn(),
          getProgress: vi.fn(),
          subscribe: () => () => {},
        },
      }}
      onDeployGroup={onDeployGroup}
    />,
  );
  return { onDeployGroup, driver };
}

const deployButton = () => screen.getByRole("button", { name: "Deploy" });
const confirmNow = () =>
  useSplitStore.getState().confirm(partQuestions(partsOf(COUNT)), useDraftStore.getState().draft);

beforeEach(() => {
  switchState.variant = "inline";
  localStorage.clear();
  useDraftStore.getState().resetDraft();
  useSplitStore.getState().clear();
  useDraftStore.setState({ draft: wideDraft(COUNT, { multi: true }) });
});

describe("A confirmed split and later draft edits", () => {
  const keeps = [
    { edit: "the title", change: () => useDraftStore.getState().setDraftField("title", "A different title") },
    {
      edit: "the template",
      change: () => useDraftStore.getState().setDraftField("template", "How far will {outcome} go?"),
    },
    { edit: "an outcome's colour", change: () => useDraftStore.getState().patchOutcome("o3", { color: "#abcdef" }) },
  ];
  const drops = [
    { edit: "an outcome renamed", change: () => useDraftStore.getState().patchOutcome("o3", { label: "Renamed" }) },
    { edit: "outcomes reordered", change: () => useDraftStore.getState().moveOutcome("o0", COUNT - 1) },
    { edit: "an outcome removed", change: () => useDraftStore.getState().removeOutcome("o3") },
    { edit: "the decision's question", change: () => useDraftStore.getState().setDraftField("name", "Who wins?") },
  ];

  it("A1 stays confirmed after the title, template or colour changes, and is dropped after a rename, reorder, removal or question change", async () => {
    for (const { edit, change } of keeps) {
      useDraftStore.setState({ draft: wideDraft(COUNT, { multi: true }) });
      useSplitStore.getState().clear();
      confirmNow();
      const view = renderStep();
      expect(deployButton(), `before ${edit}`).toBeEnabled();
      act(change);
      expect(deployButton(), `after ${edit}`).toBeEnabled();
      await userEvent.click(deployButton());
      expect(view.onDeployGroup, `after ${edit}`).toHaveBeenCalledTimes(1);
      cleanup();
    }

    for (const { edit, change } of drops) {
      useDraftStore.setState({ draft: wideDraft(COUNT, { multi: true }) });
      useSplitStore.getState().clear();
      confirmNow();
      const view = renderStep();
      expect(deployButton(), `before ${edit}`).toBeEnabled();
      act(change);
      expect(deployButton(), `after ${edit}`).toBeDisabled();
      await userEvent.setup({ pointerEventsCheck: 0 }).click(deployButton());
      expect(view.onDeployGroup, `after ${edit}`).not.toHaveBeenCalled();
      expect(view.driver.start, `after ${edit}`).not.toHaveBeenCalled();
      cleanup();
    }
  });
});

describe("The deploy step with the split not confirmed", () => {
  it("A3 shows the split's questions and button itself, enables Deploy once confirmed there, and never says 'in step 1 first'", async () => {
    const { onDeployGroup } = renderStep();
    const parts = partsOf(COUNT);

    expect(deployButton()).toBeDisabled();
    expect(document.body.textContent ?? "").not.toMatch(/in step 1 first/i);
    const fields = screen.getAllByRole("textbox", { name: PART_FIELD });
    expect(fields).toHaveLength(parts);
    const split = screen.getByRole("button", { name: `Split into ${parts} sessions` });

    const questions = partQuestions(parts);
    for (const [i, field] of fields.entries()) fireEvent.change(field, { target: { value: questions[i] } });
    await userEvent.click(split);

    expect(deployButton()).toBeEnabled();
    expect(document.body.textContent ?? "").not.toMatch(/in step 1 first/i);
    await userEvent.click(deployButton());
    expect(onDeployGroup).toHaveBeenCalledWith(questions);
  });
});

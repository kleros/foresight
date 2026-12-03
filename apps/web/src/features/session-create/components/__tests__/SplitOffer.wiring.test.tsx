import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { wideDraft } from "../../__tests__/support/wideDraft";
import type { SessionDeployDriver, SessionDeployProgress } from "../../deploy/types";
import { batchCount, deployMode } from "../../flow/params";
import { useDraftStore } from "../../stores/draftStore";
import { MAX_SESSION_OUTCOMES, type SplitOfferVariant } from "../../utils/splitDraft";
import { DeployStep } from "../DeployStep";
import { ParentMarketStep } from "../ParentMarketStep";

/** The switch, flipped per test through the module every consumer reads it from. */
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

const seed = (count: number, multi: boolean) => useDraftStore.setState({ draft: wideDraft(count, { multi }) });

const progressOf = (outcomeCount: number): SessionDeployProgress => ({
  stage: "idle",
  mode: deployMode(outcomeCount),
  batch: 1,
  batches: batchCount(outcomeCount),
  parent: { state: "pending" },
  children: Array.from({ length: outcomeCount }, () => ({ state: "pending" as const })),
  batchSteps: [],
});

function stubDriver(): SessionDeployDriver {
  return {
    start: vi.fn(),
    recover: vi.fn(),
    continueRecovered: vi.fn(),
    retry: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
    getProgress: () => progressOf(0),
    subscribe: () => () => {},
  };
}

function renderDeployStep(outcomeCount: number) {
  const driver = stubDriver();
  render(
    <DeployStep
      assessment={draftAssessment()}
      active
      walletConnected
      walletSlot={null}
      signedIn
      signInSlot={null}
      progress={progressOf(outcomeCount)}
      driver={driver}
      gateway="https://gateway.test/ipfs"
    />,
  );
  return driver;
}

const renderDraftStep = () => render(<ParentMarketStep assessment={draftAssessment()} active now={NOW} zone="UTC" />);

beforeEach(() => {
  localStorage.clear();
  useDraftStore.getState().resetDraft();
});

describe("The split switch set to the inline notice", () => {
  beforeEach(() => {
    switchState.variant = "inline";
  });

  it("offers the split inside the draft step, one question per part", () => {
    seed(OVER_CAP, true);
    renderDraftStep();

    expect(screen.getAllByRole("textbox", { name: PART_FIELD }).length).toBeGreaterThanOrEqual(2);
  });

  it("offers nothing in the draft step at the cap", () => {
    seed(MAX_SESSION_OUTCOMES, true);
    renderDraftStep();

    expect(screen.getAllByRole("textbox", { name: "Outcome name" })).toHaveLength(MAX_SESSION_OUTCOMES);
    expect(screen.queryAllByRole("textbox", { name: PART_FIELD })).toHaveLength(0);
  });

  it("offers no split in the draft step for a single-winner draft over the cap", () => {
    seed(OVER_CAP, false);
    renderDraftStep();

    expect(screen.getAllByRole("textbox", { name: "Outcome name" })).toHaveLength(OVER_CAP);
    expect(screen.queryAllByRole("textbox", { name: PART_FIELD })).toHaveLength(0);
  });

  it("opens no confirm dialog at deploy", async () => {
    seed(OVER_CAP, true);
    renderDeployStep(OVER_CAP);

    // The inline variant may hold the button back until the split is taken.
    await userEvent.setup({ pointerEventsCheck: 0 }).click(screen.getByRole("button", { name: "Deploy" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("The split switch set to the confirm dialog", () => {
  beforeEach(() => {
    switchState.variant = "dialog";
  });

  it("asks before deploying a multi-select draft over the cap, and deploys nothing yet", async () => {
    seed(OVER_CAP, true);
    const driver = renderDeployStep(OVER_CAP);

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getAllByRole("textbox", { name: PART_FIELD }).length).toBeGreaterThanOrEqual(2);
    expect(driver.start).not.toHaveBeenCalled();
  });

  it("deploys a multi-select draft at the cap without asking", async () => {
    seed(MAX_SESSION_OUTCOMES, true);
    const driver = renderDeployStep(MAX_SESSION_OUTCOMES);

    await userEvent.click(screen.getByRole("button", { name: "Deploy" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(driver.start).toHaveBeenCalledTimes(1);
  });

  it("puts no notice in the draft step", () => {
    seed(OVER_CAP, true);
    renderDraftStep();

    expect(screen.getAllByRole("textbox", { name: "Outcome name" })).toHaveLength(OVER_CAP);
    expect(screen.queryAllByRole("textbox", { name: PART_FIELD })).toHaveLength(0);
  });
});

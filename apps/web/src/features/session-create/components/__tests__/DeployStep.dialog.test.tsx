import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { GroupDeployDriver } from "../../deploy/groupDeploy";
import type { SessionDeployDriver, SessionDeployProgress } from "../../deploy/types";
import { useDraftStore } from "../../stores/draftStore";
import { useSplitStore } from "../../stores/splitStore";
import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import { DeployStep } from "../DeployStep";

vi.mock("../../utils/splitDraft", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/splitDraft")>()),
  SPLIT_OFFER_VARIANT: "dialog",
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

beforeEach(() => {
  localStorage.clear();
  useDraftStore.setState({ draft: wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true }) });
  useSplitStore.getState().withdraw();
});

describe("The confirm dialog's split", () => {
  it("is taken and deployed through the group once confirmed, never through the single run", async () => {
    const driver = { start: vi.fn() } as unknown as SessionDeployDriver;
    const groupDriver = { start: vi.fn() } as unknown as GroupDeployDriver;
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
        group={{ driver: groupDriver, progress: { stage: "idle", members: [] } }}
      />,
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Deploy" }));
    const dialog = screen.getByRole("dialog");
    const questions = partQuestions(2);
    for (const [i, field] of within(dialog)
      .getAllByRole("textbox", { name: /part \d+/i })
      .entries()) {
      await user.type(field, questions[i]!);
    }
    await user.click(within(dialog).getByRole("button", { name: /split/i }));

    expect(useSplitStore.getState().taken?.questions).toEqual(questions);
    expect(groupDriver.start).toHaveBeenCalledOnce();
    expect(driver.start).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

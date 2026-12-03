import { createMemoryStorage, decodeState, type FlowRunStorage } from "@foresight/tx-orchestrator";
import { describe, expect, it, vi } from "vitest";

import * as sessionPlan from "../../flow/plan";
import type { GroupDeployDriver, GroupRecord } from "../groupDeploy";
import { CTX, freshWorld, groupParts, groupTab, placesOf } from "./support/groupChain";

const settled = (driver: GroupDeployDriver) =>
  vi.waitFor(() => expect(["halted", "complete"]).toContain(driver.getProgress().stage));

describe("An unresolved prompt after a failed Continue", () => {
  it.each(
    ["wrong wallet", "declined prompt", "build failure", "storage failure"].flatMap((failure) =>
      [false, true].map((reload) => ({ failure, reload })),
    ),
  )("keeps the hold after $failure (reload: $reload)", async ({ failure, reload }) => {
    let wallet = CTX;
    let failWrite = false;
    const backing = createMemoryStorage();
    const storage: FlowRunStorage = {
      ...backing,
      setItem(key, value) {
        const stored = decodeState<GroupRecord>(value);
        if (failWrite && stored.members[2]?.steps[sessionPlan.STEP_ID.parent]?.status === "sending") {
          throw new Error("QuotaExceededError");
        }
        backing.setItem(key, value);
      },
    };
    const world = freshWorld({
      plan: (ask) => {
        if (ask.fn !== "openPhasedSession") return "ok";
        if (ask.parentN === 3) return "hang";
        return failure === "declined prompt" && ask.parentN === 4 ? "decline" : "ok";
      },
    });
    const tab = () => groupTab({ ...world, storage, ctx: () => wallet, parts: () => groupParts("key-a") });
    const before = tab();
    before.start();
    await vi.waitFor(() => expect(world.chain.openPrompts()).toBe(1));
    before.dispose();

    let after = tab();
    expect(after.getProgress().halt?.kind).toBe("held");
    if (failure === "wrong wallet") {
      wallet = { ...CTX, deployer: "0x000000000000000000000000000000000000dEaD" };
    }
    failWrite = failure === "storage failure";
    const plan = sessionPlan.planSessionDeploy;
    const buildFailure =
      failure === "build failure"
        ? vi.spyOn(sessionPlan, "planSessionDeploy").mockImplementationOnce((...args) =>
            plan(...args).map((step) => ({
              ...step,
              build: () => {
                throw new Error("Cannot build this transaction.");
              },
            })),
          )
        : undefined;
    after.retry();
    await settled(after);
    buildFailure?.mockRestore();
    const haltAfterContinue = after.getProgress().halt;

    world.chain.approveOpen();
    wallet = CTX;
    failWrite = false;
    if (reload) {
      after.dispose();
      after = tab();
    }
    after.retry();
    await settled(after);

    expect(placesOf(world.chain, world.ipfs)).toEqual(["key-a#0", "key-a#1", "key-a#2"]);
    expect(after.getProgress().stage).toBe("complete");
    expect(haltAfterContinue?.kind).toBe("held");
    expect(haltAfterContinue?.message).toMatch(/may already be on chain/);
  });
});

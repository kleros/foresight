import { describe, expect, it } from "vitest";

import {
  createGroupHooks,
  memberOfStep,
  memberStepId,
  patchMember,
  planGroupDeploy,
  type GroupDeploySnapshot,
} from "../groupPlan";
import { CHILD_BATCH_SIZE } from "../params";
import { STEP_ID } from "../plan";
import type { SessionDeployCtx } from "../types";
import { DEPLOYER, FACTORY, minedReceipt, parentDeployedLog } from "./support/chainLogs";
import { deploySnapshot, NOW_MS } from "./support/deployFixtures";

const ctx: SessionDeployCtx = { chainId: 31337, factory: FACTORY, deployer: DEPLOYER };

const group = (sizes: number[]): GroupDeploySnapshot => ({
  key: "key-a",
  startedAt: 1,
  members: sizes.map((size, i) => deploySnapshot(size, { metadataUri: `/ipfs/QmDoc${i}` })),
});

const PHASED = CHILD_BATCH_SIZE + 1;

describe("A group plan", () => {
  it("gives every member's step its own id, prefixed by the member", () => {
    const steps = planGroupDeploy(group([PHASED, PHASED, 2]), { now: NOW_MS, initial: true });
    const ids = steps.map((step) => step.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(memberStepId(0, STEP_ID.parent));
    expect(ids).toContain(memberStepId(1, STEP_ID.batch(2)));
    expect(ids).toContain(memberStepId(2, STEP_ID.atomic));
    expect(ids.map((id) => memberOfStep(id)?.index)).toEqual(ids.map((id) => Number(id.slice(1, id.indexOf("/")))));
  });

  it("plans the same ids again for a restore", () => {
    const snapshot = group([PHASED, PHASED, PHASED]);
    const first = planGroupDeploy(snapshot, { now: NOW_MS, initial: true }).map((step) => step.id);
    const again = planGroupDeploy(snapshot, { now: NOW_MS, initial: false }).map((step) => step.id);

    expect(again).toEqual(first);
  });

  it("refuses a first plan with a member already closed, and on a restore stops at that member only", async () => {
    const snapshot = group([PHASED, PHASED]);
    const closedAt = (snapshot.members[1]!.deploy.parent.openingTime + 1) * 1000;
    const late: GroupDeploySnapshot = {
      ...snapshot,
      members: [{ ...snapshot.members[0]!, sessionId: 1n }, snapshot.members[1]!],
    };

    expect(() => planGroupDeploy(late, { now: closedAt, initial: true })).toThrow(/Session 2: .*already closed/);

    const restored = planGroupDeploy(late, { now: closedAt, initial: false });
    expect(restored.map((step) => step.id)).toEqual(
      planGroupDeploy(snapshot, { now: NOW_MS, initial: true }).map((step) => step.id),
    );
    const firstBatch = restored.find((step) => step.id === memberStepId(0, STEP_ID.batch(1)))!;
    const secondParent = restored.find((step) => step.id === memberStepId(1, STEP_ID.parent))!;
    await expect(Promise.resolve(firstBatch.build(ctx, late))).resolves.toMatchObject({ to: FACTORY });
    expect(() => secondParent.build(ctx, late)).toThrow(/already closed/);
  });

  it("asks only a member's own step whether it can be skipped, and only where that step can tell", async () => {
    const steps = planGroupDeploy(group([PHASED, PHASED]), { now: NOW_MS, initial: true });
    expect(steps.find((s) => s.id === memberStepId(0, STEP_ID.parent))?.canSkip).toBeUndefined();

    const snapshot = group([PHASED, PHASED]);
    const filled: GroupDeploySnapshot = {
      ...snapshot,
      members: [snapshot.members[0]!, { ...snapshot.members[1]!, childMarkets: Array(PHASED).fill(FACTORY) }],
    };
    const batch = (i: number) => steps.find((s) => s.id === memberStepId(i, STEP_ID.batch(1)))!;
    expect(await batch(0).canSkip?.(ctx, filled)).toBe(false);
    expect(await batch(1).canSkip?.(ctx, filled)).toBe(true);
  });
});

describe("A group's after-step hook", () => {
  it("folds a member's receipt into that member alone", async () => {
    const snapshot = group([PHASED, PHASED, PHASED]);
    const result = await createGroupHooks().afterStep!({
      ctx,
      snapshot,
      completed: {
        stepId: memberStepId(1, STEP_ID.parent),
        label: "parent",
        outcome: { status: "confirmed", hash: "0x01", blockNumber: 1n },
      },
      receipt: minedReceipt([parentDeployedLog({ sessionId: 7n })]),
      pending: [],
    });

    const patch = result && "snapshotPatch" in result ? result.snapshotPatch : undefined;
    expect(typeof patch).toBe("function");
    const next = (patch as (prev: GroupDeploySnapshot) => GroupDeploySnapshot)(snapshot);
    expect(next.members[1]?.sessionId).toBe(7n);
    expect(next.members[0]).toBe(snapshot.members[0]);
    expect(next.members[2]).toBe(snapshot.members[2]);
    expect(result && "inform" in result ? result.inform : undefined).toMatch(/^Session 2: /);
  });

  it("merges an object patch into one member", () => {
    const snapshot = group([PHASED, PHASED]);
    const next = patchMember(0, { sessionId: 3n })(snapshot);
    expect(next.members[0]?.sessionId).toBe(3n);
    expect(next.members[1]).toBe(snapshot.members[1]);
  });
});

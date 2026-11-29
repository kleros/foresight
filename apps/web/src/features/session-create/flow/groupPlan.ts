import type { AfterStepResult, FlowHooks, TxStep } from "@foresight/tx-orchestrator";

import { createSessionCreateHooks, planSessionDeploy } from "./plan";
import type { SessionDeployCtx, SessionDeploySnapshot, SessionLookup } from "./types";

/**
 * The `session-create-group` adapter: every member's session plan, run back to
 * back in one run, each step lensed onto its member's snapshot.
 */

/** A member whose transaction may be on chain with no hash or receipt to show it. */
export type GroupHold = {
  stepId: string;
  /**
   * `unknown`: a prompt was open when the page closed. `dropped`: a broadcast hash no node knows.
   * `uncertain`: the wallet's send failed with an error that does not rule out a broadcast.
   */
  kind: "unknown" | "dropped" | "uncertain";
};

export type GroupDeploySnapshot = {
  key: string;
  /** Seconds, off the chain. */
  startedAt: number;
  /** In part order. Each carries its own published document's uri. */
  members: SessionDeploySnapshot[];
  hold?: GroupHold;
};

type GroupStep = TxStep<GroupDeploySnapshot, SessionDeployCtx>;

const MEMBER_ID = /^m(\d+)\/(.+)$/;

export const memberStepId = (index: number, inner: string) => `m${index}/${inner}`;

/** The member a group step belongs to, and the id its own plan gives it. */
export function memberOfStep(stepId: string): { index: number; inner: string } | null {
  const match = MEMBER_ID.exec(stepId);
  if (!match) return null;
  return { index: Number(match[1]), inner: match[2]! };
}

function memberAt(snapshot: Readonly<GroupDeploySnapshot>, index: number): SessionDeploySnapshot {
  const member = snapshot.members[index];
  if (!member) throw new Error(`The group has no session ${index + 1}.`);
  return member;
}

/** Folds a member's patch into the group so only that member changes. */
export function patchMember(
  index: number,
  patch: NonNullable<AfterStepResult<SessionDeploySnapshot, SessionDeployCtx>["snapshotPatch"]>,
): (prev: Readonly<GroupDeploySnapshot>) => GroupDeploySnapshot {
  return (prev) => ({
    ...prev,
    members: prev.members.map((member, i) =>
      i !== index ? member : typeof patch === "function" ? patch(member) : { ...member, ...patch },
    ),
  });
}

function lens(
  index: number,
  step: TxStep<SessionDeploySnapshot, SessionDeployCtx>,
  check?: (member: SessionDeploySnapshot) => void,
): GroupStep {
  const { canSkip, build } = step;
  return {
    id: memberStepId(index, step.id),
    label: `Session ${index + 1}: ${step.label}`,
    // Only where the member's own step has one: reconcile reads its presence as "can self-check".
    ...(canSkip ? { canSkip: (ctx, snap) => canSkip(ctx, memberAt(snap, index)) } : {}),
    build: (ctx, snap) => {
      const member = memberAt(snap, index);
      check?.(member);
      return build(ctx, member);
    },
  };
}

/**
 * @param now milliseconds.
 * @param initial the first plan, before anything is signed: a member already closed refuses the whole group.
 */
export function planGroupDeploy(
  snapshot: GroupDeploySnapshot,
  opts: { now: number; findSession?: SessionLookup; initial: boolean },
): GroupStep[] {
  return snapshot.members.flatMap((member, index) => {
    try {
      return planSessionDeploy(member, opts).map((step) => lens(index, step));
    } catch (error) {
      if (opts.initial) {
        throw new Error(`Session ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
      }
      // Same ids, so a restore matches them; the check runs again on the live member before each build.
      return planSessionDeploy(member, { ...opts, now: 0 }).map((step) =>
        lens(index, step, (live) => void planSessionDeploy(live, opts)),
      );
    }
  });
}

export function createGroupHooks(
  deps: { findSession?: SessionLookup } = {},
): FlowHooks<GroupDeploySnapshot, SessionDeployCtx> {
  const inner = createSessionCreateHooks(deps);
  return {
    async afterStep({ ctx, snapshot, completed, receipt }) {
      const member = memberOfStep(completed.stepId);
      if (!member || !inner.afterStep) return;
      const result = await inner.afterStep({
        ctx,
        snapshot: memberAt(snapshot, member.index),
        completed: { ...completed, stepId: member.inner },
        receipt,
        pending: [],
      });
      if (!result) return;
      return {
        ...(result.snapshotPatch ? { snapshotPatch: patchMember(member.index, result.snapshotPatch) } : {}),
        ...(result.inform ? { inform: `Session ${member.index + 1}: ${result.inform}` } : {}),
        ...(result.pause ? { pause: true } : {}),
      };
    },
  };
}

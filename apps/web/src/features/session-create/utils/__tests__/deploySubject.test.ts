import { describe, expect, it } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import type { GroupDeployProgress } from "../../deploy/groupDeploy";
import type { SessionDeployProgress } from "../../deploy/types";
import { deploySubject, isDraftSubject } from "../deploySubject";
import { MAX_SESSION_OUTCOMES } from "../splitDraft";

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

const group = (over: Partial<GroupDeployProgress> = {}): GroupDeployProgress => ({
  stage: "idle",
  members: [],
  ...over,
});

const OVER = wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true });

describe("The deploy step's subject", () => {
  it.each([
    {
      name: "a group with members, whatever the draft says",
      args: {
        single: single(),
        group: group({ members: [{ state: "success" }] }),
        draft: wideDraft(2),
        questions: null,
      },
      kind: "group-run",
    },
    {
      name: "a single run under way",
      args: { single: single({ stage: "signing" }), group: group(), draft: OVER, questions: null },
      kind: "single-run",
    },
    {
      name: "a single run offered back",
      args: {
        single: single({ resume: { stepId: "deploy", label: "x", outcome: "unknown", canSelfCheck: true } }),
        draft: OVER,
        questions: null,
      },
      kind: "single-run",
    },
    {
      name: "a draft at the cap",
      args: { single: single(), draft: wideDraft(MAX_SESSION_OUTCOMES), questions: null },
      kind: "draft-fits",
    },
    {
      name: "a single-winner draft over the cap",
      args: { single: single(), draft: wideDraft(MAX_SESSION_OUTCOMES + 1), questions: null },
      kind: "draft-blocked",
    },
    {
      name: "a split with no questions",
      args: { single: single(), draft: OVER, questions: null },
      kind: "split-unconfirmed",
    },
    {
      name: "a split with the wrong number of questions",
      args: { single: single(), draft: OVER, questions: partQuestions(3) },
      kind: "split-unconfirmed",
    },
    {
      name: "a split with one question per part",
      args: { single: single(), draft: OVER, questions: partQuestions(2) },
      kind: "split-ready",
    },
    {
      name: "a group still preparing, before any member exists",
      args: {
        single: single(),
        group: group({ preparing: true, stage: "running" }),
        draft: OVER,
        questions: partQuestions(2),
      },
      kind: "split-ready",
    },
    {
      name: "a group whose start failed before its run existed",
      args: {
        single: single(),
        group: group({ stage: "halted", failure: { message: "x", retryable: false } }),
        draft: OVER,
        questions: null,
      },
      kind: "split-unconfirmed",
    },
  ])("is $kind for $name", ({ args, kind }) => {
    const subject = deploySubject(args);
    expect(subject.kind).toBe(kind);
    expect(isDraftSubject(subject)).toBe(kind !== "group-run" && kind !== "single-run");
  });
});

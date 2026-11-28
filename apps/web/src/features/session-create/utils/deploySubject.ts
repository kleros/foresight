import { splitVerdict } from "./splitDraft";
import type { GroupDeployProgress } from "../deploy/groupDeploy";
import type { SessionDeployProgress } from "../deploy/types";
import type { SessionDraft } from "../types/draft";

/**
 * What the deploy step is about. A run, once one exists, is the subject until
 * it is reset, whatever the draft says; before that the draft is.
 */
export type DeploySubject =
  | { kind: "single-run" }
  | { kind: "group-run" }
  | { kind: "draft-fits" }
  | { kind: "draft-blocked" }
  | { kind: "split-unconfirmed"; parts: number }
  | { kind: "split-ready"; parts: number; questions: string[] };

export function deploySubject(args: {
  single: SessionDeployProgress;
  group?: GroupDeployProgress;
  draft: SessionDraft;
  /** The confirmed questions, while they still fit the draft's split. */
  questions: string[] | null;
}): DeploySubject {
  const { single, group, draft, questions } = args;
  if (group && group.members.length > 0) return { kind: "group-run" };
  if (single.stage !== "idle" || single.resume) return { kind: "single-run" };

  const verdict = splitVerdict(draft);
  if (verdict.kind === "fits") return { kind: "draft-fits" };
  if (verdict.kind === "blocked") return { kind: "draft-blocked" };
  return questions && questions.length === verdict.parts
    ? { kind: "split-ready", parts: verdict.parts, questions }
    : { kind: "split-unconfirmed", parts: verdict.parts };
}

export const isDraftSubject = (subject: DeploySubject) => subject.kind !== "single-run" && subject.kind !== "group-run";

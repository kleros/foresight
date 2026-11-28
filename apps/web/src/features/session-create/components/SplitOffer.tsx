import { useState } from "react";

import { Button, TextField } from "@kleros/ui-components-library";

import { Dialog } from "@/components/ui/Dialog";
import { ForesightIcon } from "@/components/ui/ForesightIcon";

import type { SessionDraft } from "../types/draft";
import { decisionQuestionIssue } from "../utils/assessDraft";
import {
  MAX_SESSION_OUTCOMES,
  SPLIT_OFFER_VARIANT,
  splitDraft,
  splitVerdict,
  type SplitOfferVariant,
} from "../utils/splitDraft";

export type SplitOfferProps = {
  draft: SessionDraft;
  /** Defaults to `SPLIT_OFFER_VARIANT`. */
  variant?: SplitOfferVariant;
  /** One question per part, in part order. */
  onConfirm: (questions: string[]) => void;
  onCancel?: () => void;
  /** Inline only: questions already confirmed for this draft as it stands. */
  taken?: string[] | null;
  /** Called on every edit of a question, so a confirmed split can be withdrawn. */
  onEdit?: () => void;
};

/** What each part holds, read off the same split the deploy makes. */
function partSummaries(draft: SessionDraft, parts: number): string[] {
  const placeholder = Array.from({ length: parts }, () => "");
  let first = 1;
  return splitDraft(draft, { questions: placeholder, groupKey: "preview" }).map((part) => {
    const outcomes = part.draft.outcomes;
    const last = first + outcomes.length - 1;
    const names = `${outcomes[0]?.label.trim() || "unnamed"} to ${outcomes[outcomes.length - 1]?.label.trim() || "unnamed"}`;
    const line = `Outcomes ${first}-${last} (${outcomes.length}): ${names}`;
    first = last + 1;
    return line;
  });
}

function PartQuestions({
  draft,
  parts,
  questions,
  onChange,
}: {
  draft: SessionDraft;
  parts: number;
  /** One per part. */
  questions: string[];
  onChange: (questions: string[]) => void;
}) {
  const summaries = partSummaries(draft, parts);

  return (
    <div className="flex flex-col gap-4">
      {questions.map((question, i) => {
        const issue = question ? decisionQuestionIssue(question) : null;
        return (
          <div key={i} className="flex flex-col gap-1.5">
            <span className="type-caption text-fs-text-secondary">{summaries[i]}</span>
            <TextField
              className="w-full"
              aria-label={`Question for part ${i + 1}`}
              placeholder={`The question part ${i + 1} asks`}
              value={question}
              onChange={(value) => {
                onChange(questions.map((q, j) => (j === i ? value : q)));
              }}
              variant={issue ? "error" : undefined}
              message={issue ?? undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

const answered = (questions: string[]) => questions.every((q) => decisionQuestionIssue(q) === null);

function BlockedNotice({ count }: { count: number }) {
  return (
    <div className="rounded-fs bg-fs-tone-error-bg border-fs-tone-error flex gap-3.5 border px-4.5 py-4">
      <ForesightIcon name="alert" size={20} className="text-fs-tone-error" />
      <div className="type-label text-fs-text-primary text-pretty">
        A single-winner decision holds at most {MAX_SESSION_OUTCOMES} outcomes, and this one has {count}. Cut it to{" "}
        {MAX_SESSION_OUTCOMES}, or make it multi-categorical: only a decision where several outcomes can win keeps its
        meaning when it is spread over several sessions.
      </div>
    </div>
  );
}

function InlineOffer({ draft, parts, onConfirm, taken, onEdit }: SplitOfferProps & { parts: number }) {
  const [questions, setQuestions] = useState<string[]>(taken ?? []);
  const current = Array.from({ length: parts }, (_, i) => questions[i] ?? "");
  const isTaken = !!taken && taken.length === parts && taken.every((q, i) => q === current[i]?.trim());

  return (
    <div className="rounded-fs bg-fs-surface-tint border-fs-border flex flex-col gap-4 border px-5 py-4.5">
      <div>
        <div className="text-fs-text-primary text-sm font-semibold">
          {draft.outcomes.length} outcomes is more than one session holds ({MAX_SESSION_OUTCOMES})
        </div>
        <div className="type-label text-fs-text-secondary text-pretty">
          It deploys as {parts} sessions shown as one market. Each asks its own question over its share of the
          outcomes.
        </div>
      </div>
      <PartQuestions
        draft={draft}
        parts={parts}
        questions={current}
        onChange={(next) => {
          setQuestions(next);
          onEdit?.();
        }}
      />
      {isTaken ? (
        <div className="type-label text-fs-tone-success" role="status">
          Deploys as {parts} sessions with these questions.
        </div>
      ) : (
        <div>
          <Button
            small
            text={`Split into ${parts} sessions`}
            isDisabled={!answered(current)}
            onPress={() => onConfirm(current.map((q) => q.trim()))}
          />
        </div>
      )}
    </div>
  );
}

function DialogOffer({ draft, parts, onConfirm, onCancel }: SplitOfferProps & { parts: number }) {
  const [questions, setQuestions] = useState<string[]>([]);
  const current = Array.from({ length: parts }, (_, i) => questions[i] ?? "");

  return (
    <Dialog
      isOpen
      onClose={() => onCancel?.()}
      title={`Deploy as ${parts} sessions`}
      hint={`${draft.outcomes.length} outcomes is more than one session holds (${MAX_SESSION_OUTCOMES}). Each session asks its own question over its share of the outcomes, and they are shown as one market.`}
    >
      <div className="flex w-[min(36rem,calc(100vw-5rem))] flex-col gap-6">
        <PartQuestions draft={draft} parts={parts} questions={current} onChange={setQuestions} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button small variant="secondary" text="Cancel" onPress={() => onCancel?.()} />
          <Button
            small
            text={`Split into ${parts} sessions`}
            isDisabled={!answered(current)}
            onPress={() => onConfirm(current.map((q) => q.trim()))}
          />
        </div>
      </div>
    </Dialog>
  );
}

export function SplitOffer(props: SplitOfferProps) {
  const verdict = splitVerdict(props.draft);
  if (verdict.kind === "fits") return null;
  if (verdict.kind === "blocked") return <BlockedNotice count={props.draft.outcomes.length} />;

  const variant = props.variant ?? SPLIT_OFFER_VARIANT;
  return variant === "dialog" ? (
    <DialogOffer {...props} parts={verdict.parts} />
  ) : (
    <InlineOffer {...props} parts={verdict.parts} />
  );
}

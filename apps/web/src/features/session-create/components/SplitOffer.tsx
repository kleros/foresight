import { useState } from "react";

import { Button, TextField } from "@kleros/ui-components-library";

import { Dialog } from "@/components/ui/Dialog";

import type { SessionDraft } from "../types/draft";
import { decisionQuestionIssue } from "../utils/assessDraft";
import {
  MAX_SESSION_OUTCOMES,
  partSizes,
  SPLIT_OFFER_VARIANT,
  splitVerdict,
  type SplitOfferVariant,
} from "../utils/splitDraft";

export type SplitOfferProps = {
  draft: SessionDraft;
  /** Defaults to `SPLIT_OFFER_VARIANT`. */
  variant?: SplitOfferVariant;
  /** One question per part, in part order. */
  onConfirm: (questions: string[]) => void;
  /** A question was edited after the split was taken. */
  onRevoke?: () => void;
  onCancel?: () => void;
};

/** The first and last outcome, 1-based, of each part. */
function partRanges(count: number, parts: number): Array<[number, number]> {
  let last = 0;
  return partSizes(count, parts).map((size) => {
    const first = last + 1;
    last += size;
    return [first, last];
  });
}

function PartQuestions({
  draft,
  parts,
  onConfirm,
  onRevoke,
  onCancel,
}: {
  draft: SessionDraft;
  parts: number;
  onConfirm: (questions: string[]) => void;
  onRevoke?: () => void;
  onCancel?: () => void;
}) {
  const [questions, setQuestions] = useState(() => Array.from({ length: parts }, () => ""));
  const [taken, setTaken] = useState(false);
  const ranges = partRanges(draft.outcomes.length, parts);
  const issues = questions.map(decisionQuestionIssue);
  const answered = questions.length === parts && issues.every((issue) => issue === null);

  return (
    <div className="flex flex-col gap-4">
      {ranges.map(([first, last], i) => (
        <div key={i}>
          <div className="type-caption text-fs-text-secondary pb-1">
            Part {i + 1}: outcomes {first} to {last}
          </div>
          <TextField
            className="w-full"
            aria-label={`Question for part ${i + 1}`}
            value={questions[i] ?? ""}
            onChange={(v) => {
              if (taken) onRevoke?.();
              setTaken(false);
              setQuestions((all) => all.map((q, j) => (j === i ? v : q)));
            }}
            placeholder={draft.name}
            variant={questions[i] && issues[i] ? "error" : undefined}
            message={questions[i] && issues[i] ? (issues[i] ?? undefined) : undefined}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-4">
        <Button
          text={`Split into ${parts} sessions`}
          small
          isDisabled={!answered}
          onPress={() => {
            setTaken(true);
            onConfirm(questions);
          }}
        />
        {onCancel ? <Button text="Cancel" variant="secondary" small onPress={onCancel} /> : null}
        {taken ? (
          <span role="status" className="type-caption text-fs-text-secondary">
            Deploy opens {parts} sessions, one per part.
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Offers a draft over the outcome cap a split into one group, or says why it cannot have one. */
export function SplitOffer({ draft, variant = SPLIT_OFFER_VARIANT, onConfirm, onRevoke, onCancel }: SplitOfferProps) {
  const verdict = splitVerdict(draft);
  // Questions belong to the outcomes each part held when they were typed.
  const partsKey = draft.outcomes.map((o) => o.id).join("|");
  if (verdict.kind === "fits") return null;

  if (verdict.kind === "blocked") {
    return (
      <div className="rounded-fs bg-fs-tone-error-bg border-fs-tone-error border px-4.5 py-4">
        <div className="text-fs-text-primary text-sm font-semibold">Too many outcomes for one session</div>
        <div className="type-label text-fs-text-primary text-pretty">
          A session takes at most {MAX_SESSION_OUTCOMES} outcomes. A single-winner decision cannot be split without
          changing what it asks, so remove outcomes or make it multi-categorical.
        </div>
      </div>
    );
  }

  const hint =
    `A session takes at most ${MAX_SESSION_OUTCOMES} outcomes, so these ${draft.outcomes.length} go into ` +
    `${verdict.parts} sessions shown as one group. Each part asks its own question.`;

  if (variant === "dialog") {
    return (
      <Dialog isOpen onClose={() => onCancel?.()} title="Split into sessions" hint={hint} className="w-120">
        <PartQuestions
          key={partsKey}
          draft={draft}
          parts={verdict.parts}
          onConfirm={onConfirm}
          onRevoke={onRevoke}
          onCancel={() => onCancel?.()}
        />
      </Dialog>
    );
  }

  return (
    <div className="rounded-fs bg-fs-surface-tint border-fs-border flex flex-col gap-4 border px-4.5 py-4">
      <div>
        <div className="text-fs-text-primary text-sm font-semibold">Split into sessions</div>
        <div className="type-label text-fs-text-secondary text-pretty">{hint}</div>
      </div>
      <PartQuestions
        key={partsKey}
        draft={draft}
        parts={verdict.parts}
        onConfirm={onConfirm}
        onRevoke={onRevoke}
        onCancel={onCancel}
      />
    </div>
  );
}

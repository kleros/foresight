import { useState } from "react";

import { Button, TextField } from "@kleros/ui-components-library";

import { Modal } from "@/components/ui/Modal";
import { StatusChip } from "@/components/ui/StatusChip";

import type { SessionDraft } from "../types/draft";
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
  /** Questions confirmed earlier, to edit rather than retype. */
  initial?: string[];
  /** The questions confirmed for this draft as it stands; matching fields show as confirmed. */
  confirmed?: readonly string[] | null;
};

/** Reality.eth substitutes the question into JSON unescaped, and brackets are reserved for the unit. */
const UNQUOTABLE = /["\\[\]\u241f]/;

/** Why a part's question cannot be asked, or null. */
function questionProblem(question: string, others: string[]): string | null {
  const trimmed = question.trim();
  if (!trimmed) return null;
  if (UNQUOTABLE.test(trimmed)) return "Quotes, backslashes and square brackets cannot go in a question.";
  if (others.some((other) => other.trim().toLowerCase() === trimmed.toLowerCase())) {
    return "Another part asks the same question.";
  }
  return null;
}

function BlockedNotice({ count }: { count: number }) {
  return (
    <div className="rounded-fs bg-fs-tone-warning-bg border-fs-tone-warning border px-4.5 py-4">
      <div className="text-fs-text-primary text-sm font-semibold">Too many outcomes for one session</div>
      <div className="type-label text-fs-text-primary text-pretty">
        A single-winner decision holds at most {MAX_SESSION_OUTCOMES} outcomes, fewer with long names, and this one has{" "}
        {count}. Remove or shorten some, or make it multi-categorical so it can be deployed as a group of sessions.
      </div>
    </div>
  );
}

function SplitQuestions({
  draft,
  parts,
  initial,
  confirmed,
  onConfirm,
  onCancel,
}: {
  draft: SessionDraft;
  parts: number;
  initial?: string[];
  confirmed?: readonly string[] | null;
  onConfirm: (questions: string[]) => void;
  onCancel?: () => void;
}) {
  const [typed, setTyped] = useState<string[]>(() => initial ?? []);
  const asked = draft.name.trim();
  const questions = Array.from({ length: parts }, (_, i) => typed[i] ?? (asked && `${asked} (${i + 1} of ${parts})`));
  // The partition the questions will be asked of, keyed so it never draws a group key here.
  const preview = splitDraft(draft, { questions, groupKey: "preview" });
  const problems = questions.map((q, i) =>
    questionProblem(
      q,
      questions.filter((_, j) => j !== i),
    ),
  );
  const ready = questions.every((q, i) => q.trim() && !problems[i]);
  const isConfirmed = !!confirmed && questions.every((q, i) => q === confirmed[i]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="text-fs-text-primary text-sm font-semibold">Split into {parts} sessions</div>
        <div className="type-label text-fs-text-secondary text-pretty">
          A session holds at most {MAX_SESSION_OUTCOMES} outcomes, fewer with long names, and this draft has{" "}
          {draft.outcomes.length}. It can be deployed as {parts} sessions shown together as one group. Each asks its own
          question about its own outcomes; everything else is the same in each.
        </div>
      </div>
      {preview.map((part, i) => {
        const outcomes = part.draft.outcomes;
        const first = outcomes[0]?.label.trim() || "outcome";
        const last = outcomes[outcomes.length - 1]?.label.trim() || "outcome";
        return (
          <div key={i}>
            <TextField
              className="w-full"
              aria-label={`Question for part ${i + 1}`}
              placeholder={`Question for part ${i + 1}`}
              value={questions[i]}
              onChange={(value) => setTyped(() => questions.map((question, j) => (j === i ? value : question)))}
              variant={problems[i] ? "error" : undefined}
              message={problems[i] ?? undefined}
            />
            <div className="type-caption text-fs-text-secondary pt-1">
              Part {i + 1}: {outcomes.length} outcomes, {first} to {last}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-4">
        {isConfirmed ? (
          <StatusChip tone="done" label="Split confirmed" />
        ) : (
          <Button
            small
            text={`Split into ${parts} sessions`}
            isDisabled={!ready}
            onPress={() => onConfirm(questions)}
          />
        )}
        {onCancel ? <Button text="Cancel" variant="secondary" onPress={onCancel} /> : null}
      </div>
    </div>
  );
}

export function SplitOffer({ draft, variant, onConfirm, onCancel, initial, confirmed }: SplitOfferProps) {
  const verdict = splitVerdict(draft);
  if (verdict.kind === "fits") return null;
  if (verdict.kind === "blocked") return <BlockedNotice count={draft.outcomes.length} />;

  // Read here rather than at module load, so the switch is whatever it says now.
  const shown = variant ?? SPLIT_OFFER_VARIANT;
  const questions = (
    <SplitQuestions
      draft={draft}
      parts={verdict.parts}
      initial={initial}
      confirmed={confirmed}
      onConfirm={onConfirm}
      onCancel={shown === "dialog" ? (onCancel ?? (() => {})) : onCancel}
    />
  );

  if (shown === "inline") {
    return (
      <div
        className="rounded-fs bg-fs-surface-tint border-fs-border border px-4.5 py-4"
        role="group"
        aria-label="Split"
      >
        {questions}
      </div>
    );
  }

  return (
    <Modal
      isOpen
      isDismissable
      ariaLabel="Split into a group"
      onOpenChange={(open) => {
        if (!open) onCancel?.();
      }}
      className="rounded-fs bg-fs-surface border-fs-border max-h-[85vh] w-[min(560px,calc(100vw-32px))] overflow-y-auto border px-6 py-5"
    >
      {questions}
    </Modal>
  );
}

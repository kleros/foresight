import { useState } from "react";

import { Button, Datepicker, Switch, TextField } from "@kleros/ui-components-library";
import clsx from "clsx";

import { Select } from "@/components/ui/Select";

import DragAndDropIcon from "@/assets/svg/drag-and-drop.svg";
import PlusIcon from "@/assets/svg/plus.svg";
import TrashIcon from "@/assets/svg/trash.svg";

import { formatUtcInstant, utcInstant } from "@/utils/date";

import { AdvancedToggle, FieldLabel, InfoTip } from "./fields";
import { SectionHeader } from "./SectionHeader";
import { SplitOffer } from "./SplitOffer";
import { useTouched } from "../hooks/useTouched";
import { useDraftStore } from "../stores/draftStore";
import { confirmedSplitQuestions, useSplitStore } from "../stores/splitStore";
import type { DraftAssessment } from "../types/draft";
import { LONG_RUN_NOTE } from "../utils/assessDraft";
import {
  closeOnFirstPick,
  firstPickDefault,
  localNow,
  splitCalendarValue,
  toCalendarValue,
} from "../utils/calendarValue";
import { CATEGORIES, LANGUAGES } from "../utils/marketOptions";
import { scaleToWei } from "../utils/scaleToWei";
import { slugToken } from "../utils/slugToken";
import { SPLIT_OFFER_VARIANT, splitVerdict } from "../utils/splitDraft";

const hasBrackets = (s: string) => /[[\]]/.test(s);

/** Outcome order is the order the branch markets are created in, so it is deployed state, not presentation. */
export function ParentMarketStep({
  assessment,
  active,
  now,
  zone,
}: {
  assessment: DraftAssessment;
  active: boolean;
  now: Date;
  /** Empty until mounted: the server sits in a zone of its own. */
  zone: string;
}) {
  const { draft, setDraftField, patchOutcome, setOutcomeToken, addOutcome, removeOutcome, moveOutcome } =
    useDraftStore();
  const [advanced, setAdvanced] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const { touched, touch } = useTouched();
  const splitQuestions = useSplitStore((s) => s.questions);
  const splitConfirmed = useSplitStore((s) => confirmedSplitQuestions(s, draft) !== null);
  const confirmSplit = useSplitStore((s) => s.confirm);
  const verdict = splitVerdict(draft);
  // The dialog variant asks at deploy instead; a blocked draft is said here in both.
  const offerHere = verdict.kind === "blocked" || (verdict.kind === "split" && SPLIT_OFFER_VARIANT === "inline");

  const dupLabels = new Set<string>();
  {
    const seen = new Set<string>();
    for (const o of draft.outcomes) {
      const k = o.label.trim().toLowerCase();
      if (!k) continue;
      if (seen.has(k)) dupLabels.add(k);
      else seen.add(k);
    }
  }
  const tokens = draft.outcomes.map((o) => slugToken(o.token || o.label));
  const dupTokens = new Set(tokens.filter((t, i) => t && tokens.indexOf(t) !== i));

  const namelessTokens = draft.outcomes.some((o) => o.label.trim() && !slugToken(o.token || o.label));

  const bond = scaleToWei(draft.minBond);
  const bondOk = bond !== null && bond > 0n;
  const longRunning = assessment.warnings.some((w) => w.step === 1 && w.text.includes(LONG_RUN_NOTE));
  const advancedNeedsAttention = !bondOk || dupTokens.size > 0 || namelessTokens;
  const decisionUtc = formatUtcInstant(utcInstant(draft.decisionDate, draft.decisionTime));

  return (
    <section
      id="sec1"
      data-screen-label="Step 1: Decision market"
      className="border-fs-border scroll-mt-20 border-b pb-20 max-[1040px]:scroll-mt-36"
    >
      <SectionHeader
        step={1}
        kicker="Decision market"
        title="What is being decided?"
        lede="One market per outcome is created from this list, in this order."
        hint="This step is the parent: the decision everyone trades on, like 'Which venue do we book?' with outcomes Lisbon and Prague. Each outcome then gets its own branch market in step 2, measuring what follows from choosing it."
        ok={assessment.steps.parent}
        active={active}
      />

      <div className="fs-card flex flex-col gap-7 px-8 py-7">
        <div>
          <FieldLabel>
            <span className="type-label text-fs-text-secondary">Decision</span>
            <InfoTip text="The parent market question. The session's own title and name are set below, in the display step." />
          </FieldLabel>
          <TextField
            className="w-full"
            aria-label="Decision"
            value={draft.name}
            onChange={(v) => setDraftField("name", v)}
            placeholder="Which option should we choose?"
            variant={hasBrackets(draft.name) ? "error" : undefined}
            message={
              hasBrackets(draft.name)
                ? "Square brackets are reserved: the unit is appended in them. Remove them here."
                : undefined
            }
          />
        </div>

        <div>
          <FieldLabel>
            <span className="type-label text-fs-text-secondary">Outcomes</span>
            <InfoTip text="Every outcome gets its own market, in this order, so the order you set here is the order people will see." />
          </FieldLabel>
          <div className="flex flex-col gap-2">
            {draft.outcomes.map((o, index) => {
              const dup = dupLabels.has(o.label.trim().toLowerCase());
              return (
                <div
                  key={o.id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragId && dragId !== o.id) moveOutcome(dragId, index);
                  }}
                  className={clsx(
                    "fs-echo rounded-fs bg-fs-surface-sunken grid grid-cols-[20px_24px_minmax(0,1fr)_32px] items-center gap-3 border px-2.5 py-1.5",
                    dup || (!o.label.trim() && touched(o.id)) ? "border-fs-tone-error" : "border-fs-border",
                    dragId === o.id && "opacity-60",
                  )}
                >
                  {/* Only the grip drags: a draggable row would hijack text selection in the input.
                      Arrow keys do the same move, since dragging is the one action here a keyboard
                      cannot reach, and the order is deployed state rather than presentation. */}
                  <span
                    draggable
                    onDragStart={() => setDragId(o.id)}
                    onDragEnd={() => setDragId(null)}
                    onKeyDown={(e) => {
                      const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : null;
                      if (to === null || to < 0 || to >= draft.outcomes.length) return;
                      e.preventDefault();
                      moveOutcome(o.id, to);
                    }}
                    className="text-fs-text-secondary cursor-grab"
                    aria-label={`Reorder ${o.label || "outcome"}, currently ${index + 1} of ${draft.outcomes.length}. Use the arrow keys.`}
                    role="button"
                    tabIndex={0}
                  >
                    <DragAndDropIcon width={16} height={16} />
                  </span>
                  <span className="rounded-fs bg-fs-surface-tint type-caption text-fs-text-secondary inline-flex h-6 w-6 flex-none items-center justify-center tabular-nums">
                    {index + 1}
                  </span>
                  <TextField
                    className="w-full"
                    value={o.label}
                    onChange={(v) => patchOutcome(o.id, { label: v })}
                    onBlur={() => touch(o.id)}
                    placeholder="Outcome name"
                    aria-label="Outcome name"
                  />
                  <button
                    type="button"
                    onClick={() => removeOutcome(o.id)}
                    disabled={draft.outcomes.length <= 2}
                    aria-label="Remove outcome"
                    className="fs-echo rounded-fs text-fs-text-secondary flex h-8 w-8 cursor-pointer items-center justify-center border-none bg-transparent disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <TrashIcon width={16} height={16} />
                  </button>
                </div>
              );
            })}
          </div>
          {dupLabels.size > 0 ? (
            <div className="type-caption text-fs-tone-error pt-2">
              Outcomes must be distinct: one name appears twice.
            </div>
          ) : null}
          <div className="pt-3">
            <Button
              text="Add outcome"
              variant="secondary"
              small
              Icon={PlusIcon}
              onPress={addOutcome}
              className="text-fs-accent"
            />
          </div>
          {offerHere ? (
            <div className="pt-4">
              <SplitOffer
                variant="inline"
                draft={draft}
                initial={splitQuestions ?? undefined}
                onConfirm={(questions) => confirmSplit(questions, draft)}
              />
              {verdict.kind === "split" && splitQuestions ? (
                <div className="type-caption text-fs-text-secondary pt-2" role="status">
                  {splitConfirmed
                    ? `Split confirmed. Deploy creates ${verdict.parts} sessions under the questions last confirmed.`
                    : "Draft changed. Review the split and confirm it again."}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div>
          <FieldLabel>
            <span className="type-label text-fs-text-secondary">Resolution opens{zone ? ` (${zone})` : ""}</span>
            <InfoTip text="The moment the Reality question opens for answers. After it the choice is public and no liquidity can be added; the pools keep trading while they hold liquidity. Every branch uses the same moment unless you give one its own." />
          </FieldLabel>
          <div className="w-55">
            <Datepicker
              time
              aria-label="Decision date and time"
              value={toCalendarValue(draft.decisionDate, draft.decisionTime)}
              onChange={(v) => {
                const { day, time } = splitCalendarValue(v);
                setDraftField("decisionDate", day);
                setDraftField("decisionTime", time);
              }}
              minValue={localNow(now)}
              validationBehavior="aria"
              shouldCloseOnSelect={closeOnFirstPick(draft.decisionDate)}
              defaultValue={firstPickDefault()}
            />
          </div>
          {draft.decisionDate ? (
            <div className="type-caption text-fs-text-secondary pt-2">{decisionUtc} on chain</div>
          ) : null}
          {longRunning ? (
            <div className="type-caption text-fs-tone-warning pt-2 text-pretty">
              This session {LONG_RUN_NOTE}. Traders&apos; money is tied up until it resolves.
            </div>
          ) : null}
        </div>

        <div className="border-fs-border border-t pt-5">
          <AdvancedToggle
            open={advanced}
            onToggle={() => setAdvanced((v) => !v)}
            label="Advanced settings"
            summary={advancedNeedsAttention ? "Something in here needs attention" : undefined}
            summaryTone={advancedNeedsAttention ? "error" : "muted"}
          />
          {advanced ? (
            <div className="fs-spawn flex flex-col gap-6 pt-5">
              <div className="fs-two">
                <Select
                  className="w-full"
                  label="Category"
                  options={CATEGORIES.map((c) => ({ id: c, text: c }))}
                  value={draft.category}
                  onChange={(id) => setDraftField("category", id)}
                />
                <Select
                  className="w-full"
                  label="Language"
                  options={LANGUAGES.map((l) => ({ id: l, text: l }))}
                  value={draft.language}
                  onChange={(id) => setDraftField("language", id)}
                />
                <div>
                  <FieldLabel>
                    <span className="type-label text-fs-text-secondary">Min bond</span>
                    <InfoTip text="The stake an answer to this question must post on Reality.eth. A wrong answer loses it to whoever corrects it, so a higher bond deters spam but makes answering dearer." />
                  </FieldLabel>
                  <TextField
                    className="w-full"
                    aria-label="Min bond"
                    value={draft.minBond}
                    onChange={(v) => setDraftField("minBond", v)}
                    variant={bondOk ? undefined : "error"}
                    message={bondOk ? undefined : "Must be above zero."}
                  />
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Switch
                  small
                  isSelected={draft.multi}
                  onChange={(v) => setDraftField("multi", v)}
                  aria-label="Multi-categorical"
                  className="mt-1"
                />
                <div>
                  <div className="text-fs-text-primary text-sm font-semibold">Multi-categorical</div>
                  <div className="type-caption text-fs-text-secondary">
                    More than one outcome may win, and payouts split between them.
                  </div>
                </div>
              </div>
              <div>
                <div className="flex items-baseline gap-2 pb-2">
                  <span className="type-label text-fs-text-secondary">Token names</span>
                  <span className="type-caption text-fs-text-secondary">Taken from the outcome names.</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {draft.outcomes
                    .filter((o) => o.label.trim())
                    .map((o) => (
                      <div key={o.id} className="grid grid-cols-[minmax(0,1fr)_220px] items-center gap-3">
                        <span className="type-label text-fs-text-secondary">{o.label}</span>
                        <TextField
                          className="w-full"
                          value={o.token}
                          onChange={(v) => setOutcomeToken(o.id, v)}
                          placeholder="TOKEN"
                          aria-label={`Token name for ${o.label}`}
                          variant={
                            !slugToken(o.token || o.label) || dupTokens.has(slugToken(o.token || o.label))
                              ? "error"
                              : undefined
                          }
                          message={slugToken(o.token || o.label) ? undefined : "Required: A-Z and 0-9 only."}
                        />
                      </div>
                    ))}
                </div>
                {dupTokens.size > 0 ? (
                  <div className="type-caption text-fs-tone-error pt-2">Token names must be distinct.</div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

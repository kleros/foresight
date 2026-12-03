"use client";

import { useState, type ReactElement } from "react";

import { parseUnits } from "viem";

import LightButton from "@/components/ui/LightButton";

import { formatAmount, ownedAmount } from "@/utils/amount";

import { adjustShares, GroupSharesError } from "../flow/group";

/** One session of a grouped prediction, as the review lists it. */
export interface GroupShareRow {
  sessionId: string;
  title: string;
  /** Events the visitor moved in this session. */
  moved: number;
  /** Not read: the review shows the share on screen over `moved`, so the figure follows an edit. */
  atRiskPerEvent?: bigint;
}

/** What a share splits: itself, or an estimate where credits fund part of it; amount undefined while unquoted. */
export interface ShareSplit {
  amount: bigint | undefined;
  isEstimated: boolean;
}

export interface GroupShareReviewProps {
  /** In run order; the last one's share is derived while adjusting. */
  sessions: readonly GroupShareRow[];
  total: bigint;
  /** One per session, summing to `total`. */
  shares: readonly bigint[];
  collateral: { symbol: string; decimals: number };
  /** Called with every session's share, the last derived, once an edit is accepted. */
  onSharesChange: (shares: bigint[]) => void;
  /** The shares a run froze: no Adjust. */
  isReadOnly?: boolean;
  /** One per session, what its share splits; without it, each share splits as itself. */
  splits?: readonly (ShareSplit | undefined)[];
}

/** Null unless `raw` is a decimal of at most `decimals` places. */
function parseShare(raw: string, decimals: number): bigint | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d*)?$/.test(trimmed) || (trimmed.split(".")[1] ?? "").length > decimals) return null;
  return parseUnits(trimmed, decimals);
}

/**
 * Each session's share and the collateral at risk per moved event, in a list item per session. "Adjust" opens a field
 * per session but the last, labelled with the session's title.
 */
export function GroupShareReview({
  sessions,
  total,
  shares,
  collateral,
  onSharesChange,
  isReadOnly = false,
  splits,
}: GroupShareReviewProps): ReactElement {
  const [isAdjusting, setIsAdjusting] = useState(false);
  /** What the visitor typed, by session index, until an edit is accepted. */
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [error, setError] = useState<string>();
  const { symbol, decimals } = collateral;
  const amount = (value: bigint) => `${ownedAmount(value, decimals)} ${symbol}`;

  function commit() {
    const edits = sessions.slice(0, -1).map((_, index) => {
      const draft = drafts[index];
      return draft === undefined ? (shares[index] ?? 0n) : parseShare(draft, decimals);
    });
    if (edits.some((edit) => edit === null)) {
      setError(`Enter each share as an amount of ${symbol}.`);
      return;
    }
    try {
      const next = adjustShares(
        total,
        sessions.map((session) => session.moved),
        edits as bigint[],
      );
      setDrafts({});
      setError(undefined);
      onSharesChange(next);
    } catch (reason) {
      if (!(reason instanceof GroupSharesError)) throw reason;
      setError(reason.message);
    }
  }

  /** Leaves Adjust, dropping what was typed but not yet accepted. */
  function stopAdjusting() {
    setDrafts({});
    setError(undefined);
    setIsAdjusting(false);
  }

  return (
    <div
      className="flex flex-col gap-2"
      onKeyDown={(event) => {
        // react-aria's ModalOverlay closes on Escape; while adjusting, Escape only leaves Adjust
        if (event.key !== "Escape" || !isAdjusting) return;
        event.stopPropagation();
        stopAdjusting();
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-fs-popup-text-2 text-[13px] leading-5 font-medium">{`${amount(total)} over ${sessions.length} ${sessions.length === 1 ? "question" : "questions"}`}</span>
        {!isReadOnly && (
          <LightButton
            small
            text={isAdjusting ? "Done" : "Adjust"}
            onPress={() => (isAdjusting ? stopAdjusting() : setIsAdjusting(true))}
            className="[&_.button-text]:text-fs-popup-accent-text -my-2 -mr-2 min-h-11 [&_.button-text]:text-xs [&_.button-text]:font-semibold"
          />
        )}
      </div>
      <ul className="flex flex-col gap-1.5">
        {sessions.map((session, index) => {
          const share = shares[index] ?? 0n;
          const isDerived = index === sessions.length - 1;
          const split = splits?.[index] ?? { amount: share, isEstimated: false };
          return (
            <li key={session.sessionId} className="flex items-center justify-between gap-3 text-[13px] leading-5">
              <span className="flex min-w-0 flex-col">
                {/* three lines: titles in one group often share a long opening and differ only at the end */}
                <span title={session.title} className="text-fs-popup-text line-clamp-3 font-medium wrap-break-word">
                  {session.title}
                </span>
                <span className="text-fs-popup-text-3 text-xs leading-4 tabular-nums">
                  {session.moved === 0
                    ? "No estimates"
                    : `${session.moved} ${session.moved === 1 ? "estimate" : "estimates"}${
                        split.amount === undefined
                          ? ""
                          : `, ${split.isEstimated ? "≈ " : ""}${amount(split.amount / BigInt(session.moved))} at risk per event`
                      }`}
                </span>
              </span>
              {isAdjusting && !isReadOnly && !isDerived ? (
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={`${session.title} share, in ${symbol}`}
                  value={drafts[index] ?? formatAmount(share, decimals)}
                  onChange={(event) => setDrafts((before) => ({ ...before, [index]: event.target.value }))}
                  onBlur={commit}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") commit();
                  }}
                  className="bg-fs-surface text-fs-popup-text rounded-fs-control h-8 w-28 border border-(--fs-popup-line-strong) px-2 text-right tabular-nums"
                />
              ) : (
                <span className="text-fs-popup-text shrink-0 font-semibold tabular-nums">{amount(share)}</span>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-fs-tone-error-text text-xs leading-4">
          {error}
        </p>
      )}
    </div>
  );
}

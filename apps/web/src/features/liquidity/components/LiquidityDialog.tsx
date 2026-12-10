"use client";

import { useId, useMemo, useState } from "react";

import clsx from "clsx";
import type { Address } from "viem";

import { ChevronIcon } from "@/components/ui/ChevronIcon";
import { Modal } from "@/components/ui/Modal";
import { POPUP_FRAME, PopupCloseButton } from "@/components/ui/Popup";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { StatusCallout } from "@/components/ui/StatusCallout";
import { StepsTimeline } from "@/components/ui/StepsTimeline";
import WithHelpTooltip from "@/components/ui/WithHelpTooltip";

import { formatDisplayAmount } from "@/utils/amount";
import { INERT } from "@/utils/inert";

import { AmountRow } from "./AmountRow";
import { LiquidityPopupFooter } from "./LiquidityPopupFooter";
import type { LiquidityBalances } from "../api/getLiquidityBalances";
import type { LiquidityRun } from "../hooks/useLiquidityRun";
import {
  formOf,
  useLiquiditySeed,
  type SeedForm,
  type TradeWalletNote,
  type TradeWalletRead,
} from "../hooks/useLiquiditySeed";
import type { LiquidityProgress, SeedCollateral, SessionPools } from "../types";
import { runStatus, runSteps, type PlannedRow } from "../utils/runSteps";

const COLLATERALS: SeedCollateral[] = ["sDAI", "xDAI"];

const EMPTY_FORM: SeedForm = { total: "", collateral: "sDAI", depths: [], prices: [], tradeWallet: false };

const TRADE_WALLET_HELP =
  "From your wallet, every split, approval, pool and mint is its own signature. Your trade wallet runs each " +
  "branch's in one transaction, so you sign a few times instead of many.\n\n" +
  "The positions and leftovers then belong to your trade wallet, not this wallet. Removing them in Your positions " +
  "returns their tokens to your trade wallet.";

/** A remove or merge holds the session, so this popup cannot start one. */
const TRADE_WALLET_NOTES: Record<TradeWalletNote, string> = {
  "signs one by one":
    "From this wallet, every step of this seed is its own signature. Add through your trade wallet to sign a few times instead.",
  "checking batching":
    "Checking whether this wallet can sign this seed as one batch. If it cannot, every step is its own signature, and adding through your trade wallet signs a few times instead.",
};

const HELD_ELSEWHERE = "Removing or merging from this wallet is unfinished. Finish it in Your positions first.";

/** The folded steps' one line: what there is to sign, or how far the run has got. */
function detailsHeadline(progress: LiquidityProgress | null, planned: PlannedRow[] = []) {
  const ran = progress?.kind === "seed" && progress.rows.length > 0 ? progress.signatures : undefined;
  if (ran) return `Steps and leftovers · ${ran.done} of ${ran.total} signed`;
  const total = planned.reduce((sum, row) => sum + row.signatures, 0);
  if (total === 0) return "Steps and leftovers";
  return `Steps and leftovers · ${total} ${total === 1 ? "signature" : "signatures"}`;
}

const FIELD = clsx(
  "rounded-fs-control bg-fs-surface text-fs-popup-text h-10 w-full min-w-0 border border-(--fs-popup-line) px-3",
  "text-[15px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-fs-focus-ring",
  "read-only:bg-transparent read-only:text-fs-popup-text-2",
);

/**
 * The Add liquidity popup, on the predict popup's frame: the total, each branch's depth and UP price with what
 * its pools get, what stays in the wallet, then the steps to sign, the status line and the button.
 */
export function LiquidityDialog({
  isOpen,
  onClose,
  names,
  pools,
  owner,
  balances,
  chainTime,
  closed,
  tradeWallet,
  run,
}: {
  isOpen: boolean;
  onClose: () => void;
  names: string[];
  pools: SessionPools | undefined;
  owner: Address | undefined;
  balances: LiquidityBalances | undefined;
  chainTime: bigint | undefined;
  closed: boolean;
  tradeWallet: TradeWalletRead;
  run: LiquidityRun;
}) {
  const [typed, setForm] = useState<SeedForm>(EMPTY_FORM);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) setForm(EMPTY_FORM);
  }
  const { isRunning, progress } = run;
  // a remove or merge holds the same slot; its steps and actions are the positions popup's
  const isOwn = progress?.kind === undefined || progress.kind === "seed";
  const isLocked = isRunning || (run.isHeld && isOwn);
  // a held seed shows the request it signs, which a run recovered from storage does not share with what was typed
  const signing = isLocked && progress?.request?.kind === "seed" ? progress.request.input : undefined;
  const form = useMemo(() => (signing ? formOf(signing) : typed), [signing, typed]);
  const seed = useLiquiditySeed({
    pools,
    owner,
    names,
    balances,
    chainTime,
    closed,
    form,
    tradeWallet,
    stored: signing,
  });
  const id = useId();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const balance = form.collateral === "sDAI" ? balances?.collateral : balances?.native;

  const edit = (key: "depths" | "prices", index: number, value: string) =>
    setForm((now) => {
      const list = [...now[key]];
      list[index] = value;
      return { ...now, [key]: list };
    });

  const steps = runSteps({
    kind: "seed",
    planned: seed.shown?.steps ?? [],
    progress,
    title: (row) =>
      row === "parent"
        ? form.tradeWallet
          ? "Fund your trade wallet and split"
          : "Split into outcomes"
        : `Seed ${names[Number(row.split(":")[1])] ?? "a branch"}`,
  });
  const ran = isOwn ? runStatus(progress) : run.isHeld ? { text: HELD_ELSEWHERE, tone: "warning" as const } : null;
  const problem = seed.problem;
  const status = ran ?? (problem ? { text: problem, tone: "neutral" as const } : null);
  const stopped = isOwn && (progress?.stage === "halted" || progress?.stage === "moved");

  return (
    <Modal
      ariaLabel="Add liquidity"
      isOpen={isOpen}
      isDismissable={!isRunning}
      onOpenChange={(open) => (open || isRunning ? undefined : onClose())}
      className={POPUP_FRAME}
    >
      <div className="landscape-phone:overflow-y-auto relative flex min-h-0 w-full flex-col">
        <div className="bg-fs-surface landscape-phone:sticky landscape-phone:top-0 landscape-phone:z-20 mb-2 flex h-8 shrink-0 items-center justify-between">
          <h2 className="text-fs-popup-text text-lg font-semibold tracking-[-0.01em]">Add liquidity</h2>
          <PopupCloseButton isDisabled={isRunning} onPress={onClose} />
        </div>

        <ScrollFade
          className="landscape-phone:min-h-0 landscape-phone:flex-none min-h-32 w-full"
          cue="More below"
          cueTone="border-(--fs-popup-line) text-fs-popup-text-2"
          cueLift={status ? 2 : 3}
          cueDrop={status ? 3 : 6}
          minOverflow={1}
          fadeSize={40}
        >
          <div className="flex flex-col gap-2 pt-2 short:pt-1">
            <section
              className={clsx(
                "rounded-fs-panel bg-fs-popup-panel p-4 short:px-3.5 short:py-2",
                "[background-image:var(--fs-popup-wash)]",
                // the field draws no ring of its own, so the panel wears the focus ring, inside its edge
                "has-[[data-id=total]:focus-visible]:ring-fs-focus-ring has-[[data-id=total]:focus-visible]:ring-2",
                "has-[[data-id=total]:focus-visible]:ring-inset",
              )}
            >
              <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-3">
                <label htmlFor={`${id}-total`} className="type-label text-fs-popup-text-2 font-medium">
                  Total
                </label>
                {balance !== undefined ? (
                  <span className="text-fs-popup-text-2 min-w-0 truncate text-[13px] leading-5 tabular-nums">
                    Balance: {formatDisplayAmount(balance, 18)} {form.collateral}
                  </span>
                ) : null}
              </div>
              <div className="mt-2 flex h-11 items-center gap-3 short:mt-1.5 short:h-10">
                <input
                  id={`${id}-total`}
                  data-id="total"
                  inputMode="decimal"
                  placeholder="0"
                  autoComplete="off"
                  value={form.total}
                  readOnly={isLocked}
                  onChange={(event) => setForm((now) => ({ ...now, total: event.target.value }))}
                  className={clsx(
                    "h-11 min-w-0 flex-1 border-none bg-transparent px-0 outline-none",
                    "text-fs-popup-text placeholder:text-fs-popup-text-3 text-[30px] leading-9 font-medium tracking-[-0.02em] tabular-nums",
                    "read-only:opacity-50",
                  )}
                />
                <div role="group" aria-label="Pay in" className="bg-fs-popup-chip flex shrink-0 rounded-full p-0.5">
                  {COLLATERALS.map((collateral) => (
                    <button
                      key={collateral}
                      type="button"
                      aria-pressed={form.collateral === collateral}
                      disabled={isLocked}
                      onClick={() => setForm((now) => ({ ...now, collateral }))}
                      className={clsx(
                        "h-9 rounded-full px-3 text-[15px] font-semibold",
                        "transition-colors duration-(--fs-dur-echo) ease-(--fs-ease-enter) disabled:cursor-default",
                        form.collateral === collateral
                          ? "bg-fs-surface text-fs-popup-text shadow-sm"
                          : "text-fs-popup-text-2 [@media(hover:hover)]:enabled:hover:text-fs-popup-text",
                      )}
                    >
                      {collateral}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-fs-popup-text-2 mt-1.5 text-[13px] leading-[18px] text-pretty">
                Split into every outcome, then paired with each branch&apos;s UP and DOWN.
              </p>
              <div className="mt-0.5 -mb-2.5 flex items-center">
                <label
                  className={clsx(
                    // a 44px target on the 20px row
                    "group flex min-w-0 items-center gap-2 py-3 text-[13px] leading-5 font-medium",
                    isLocked ? "text-fs-popup-text-3" : "text-fs-popup-text cursor-pointer",
                  )}
                >
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={form.tradeWallet}
                    disabled={isLocked}
                    onChange={(event) => setForm((now) => ({ ...now, tradeWallet: event.target.checked }))}
                  />
                  <span
                    aria-hidden
                    className={clsx(
                      "predict-check grid size-4 shrink-0 place-items-center rounded-[5px] border",
                      "border-fs-popup-line-strong bg-fs-surface peer-checked:border-transparent",
                      !isLocked && "[@media(hover:hover)]:group-hover:border-fs-popup-text-3",
                      "peer-focus-visible:ring-fs-focus-ring peer-focus-visible:ring-2 peer-focus-visible:ring-offset-1",
                      "peer-focus-visible:ring-offset-fs-popup-panel peer-disabled:opacity-60",
                    )}
                  >
                    <svg viewBox="0 0 10.17 10.17" className="size-2.5" fill="none">
                      <path
                        d="M1 5.52L3.92 9.17L9.17 1"
                        stroke="var(--fs-popup-on-axis)"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  Add through your trade wallet
                </label>
                <WithHelpTooltip label="About adding through the trade wallet" tooltipMsg={TRADE_WALLET_HELP} />
              </div>
              {seed.tradeWalletNote ? (
                <p className="text-fs-popup-text-2 mt-2.5 text-[13px] leading-[18px] text-pretty">
                  {TRADE_WALLET_NOTES[seed.tradeWalletNote]}
                </p>
              ) : null}
            </section>

            {seed.fields.map((field, index) => {
              const name = names[index] ?? `Branch ${index + 1}`;
              const noteId = `${id}-lock-${index}`;
              const pool = seed.shown?.pools[index];
              return (
                <section key={name} className="@container rounded-fs-panel bg-fs-popup-panel px-4 py-3">
                  <h3 className="text-fs-popup-text text-sm font-semibold wrap-anywhere">{name}</h3>
                  <div className="mt-2 grid grid-cols-2 gap-3 @max-[17rem]:grid-cols-1">
                    <label className="text-fs-popup-text-2 flex min-w-0 flex-col gap-1 text-xs font-medium">
                      <span>
                        <span className="sr-only">{name} </span>Depth
                      </span>
                      <input
                        className={FIELD}
                        inputMode="decimal"
                        autoComplete="off"
                        value={field.depth}
                        readOnly={isLocked}
                        onChange={(event) => edit("depths", index, event.target.value)}
                      />
                    </label>
                    <label className="text-fs-popup-text-2 flex min-w-0 flex-col gap-1 text-xs font-medium">
                      <span>
                        <span className="sr-only">{name} </span>UP price
                      </span>
                      <input
                        className={FIELD}
                        inputMode="decimal"
                        autoComplete="off"
                        value={field.price}
                        readOnly={field.priceLocked || isLocked}
                        aria-describedby={field.priceLocked ? noteId : undefined}
                        onChange={(event) => edit("prices", index, event.target.value)}
                      />
                    </label>
                  </div>
                  {field.priceLocked ? (
                    <p id={noteId} className="text-fs-popup-text-2 mt-1.5 text-xs leading-4 text-pretty">
                      Locked to the price of this branch&apos;s pool, which already holds liquidity.
                    </p>
                  ) : null}
                  {pool ? (
                    <dl className="mt-2 flex flex-col gap-1.5 border-t border-(--fs-popup-line) pt-2 text-[13px] leading-[18px] tabular-nums">
                      <AmountRow label="UP pool gets" amounts={pool.up} />
                      <AmountRow label="DOWN pool gets" amounts={pool.down} />
                    </dl>
                  ) : null}
                </section>
              );
            })}

            <button
              type="button"
              aria-expanded={detailsOpen}
              aria-controls={`${id}-details`}
              onClick={() => setDetailsOpen((open) => !open)}
              className={clsx(
                "rounded-fs-control relative flex h-9 w-full items-center justify-between gap-3 px-1 text-left",
                "type-label text-fs-popup-text cursor-pointer font-medium tabular-nums",
                "transition-colors duration-(--fs-dur-echo) ease-(--fs-ease-enter)",
                "[@media(hover:hover)]:hover:bg-fs-popup-hover",
                // the body's scroll area clips at its sides, so the ring sits inside the edge
                "[--fs-focus-offset:-2px]",
              )}
            >
              <span className="truncate">{detailsHeadline(progress, seed.shown?.steps)}</span>
              <ChevronIcon className={clsx("fs-chevron size-4 shrink-0", detailsOpen && "rotate-180")} />
            </button>
            {/* mounted while closed, so the toggle's aria-controls always names it; inert keeps its rows out of reach */}
            <div data-open={detailsOpen || undefined} className="fs-disclosure">
              <div className="min-h-0 overflow-hidden">
                <div
                  id={`${id}-details`}
                  aria-hidden={detailsOpen ? undefined : true}
                  {...(detailsOpen ? {} : INERT)}
                  className="flex flex-col gap-2"
                >
                  {seed.shown ? (
                    <section className="rounded-fs-panel bg-fs-popup-panel px-4 py-3">
                      <h3 className="type-label text-fs-popup-text-2 font-medium">
                        {form.tradeWallet ? "Stays in your trade wallet" : "Stays in your wallet"}
                      </h3>
                      <ul className="text-fs-popup-text mt-1 flex flex-col gap-0.5 text-[13px] leading-[18px] tabular-nums wrap-anywhere">
                        {seed.shown.leftovers.map((each) => (
                          <li key={each.label}>
                            {formatDisplayAmount(each.amount, 18)} {each.label}
                          </li>
                        ))}
                      </ul>
                      <p className="text-fs-popup-text-2 mt-1 text-xs leading-4">
                        Rounding dust of a few wei per token may stay too.
                      </p>
                    </section>
                  ) : null}

                  <div className="pt-1">
                    <StepsTimeline rows={steps} stopped={stopped} className="liquidity-steps" />
                  </div>
                </div>
              </div>
            </div>
            {stopped && !run.progress?.holdsSend ? (
              <p className="text-fs-popup-text-2 px-1 pb-1 text-xs leading-4 text-pretty">
                Starting over keeps what this run already signed in your wallet; a new run splits again.
              </p>
            ) : null}
          </div>
        </ScrollFade>

        <StatusCallout id={`${id}-status`} status={status} />

        <LiquidityPopupFooter
          run={run}
          isOwn={isOwn}
          idle={{
            text: "Add liquidity",
            isDisabled: run.isHeld || problem !== undefined || !seed.request,
            onPress: () => seed.request && run.start(seed.request),
            describedBy: !ran && problem ? `${id}-status` : undefined,
          }}
        />
      </div>
    </Modal>
  );
}

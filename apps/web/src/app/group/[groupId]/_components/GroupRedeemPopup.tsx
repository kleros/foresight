"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@kleros/ui-components-library";
import type { Address } from "viem";

import type { GroupRedeemMemberPlan } from "@/features/resolution/redeem/groupPlan";

import { Modal } from "@/components/ui/Modal";
import { POPUP_FRAME, PopupCloseButton } from "@/components/ui/Popup";
import { PopupButton } from "@/components/ui/PopupButton";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { StatusCallout } from "@/components/ui/StatusCallout";
import type { PopupStatusLine } from "@/components/ui/StatusGlyph";
import EnsureChain from "@/components/wallet/EnsureChain";

import {
  partName,
  payoutText,
  WalletParts,
  type RedeemOption,
} from "@/app/market/[parentMarket]/_components/RedeemPopup";

import type { MemberSend } from "./groupRedeem";
import { useGroupRedeem, type GroupRedeemMemberKey } from "./useGroupRedeem";

/** One member as the popup names it. */
export interface GroupRedeemMember extends GroupRedeemMemberKey {
  /** Undefined until the member's session is read. */
  title: string | undefined;
  parentMarket: Address | undefined;
  options: readonly RedeemOption[];
  parentInvalid: boolean;
}

const SEND_TEXT: Record<Exclude<MemberSend["state"], "failed" | "done">, string> = {
  queued: "To redeem",
  checking: "Checking before you sign…",
  signing: "Confirm in your wallet",
  confirming: "Confirming…",
  skipped: "Not sent: you declined an earlier redeem",
};

const BUSY: Partial<Record<MemberSend["state"], string>> = {
  checking: "Checking…",
  signing: "Confirm in your wallet",
  confirming: "Confirming…",
};

const READ_FAILED_COPY = "Could not read what your trade wallet can redeem.";

const sumOf = (values: bigint[]) => values.reduce((total, each) => total + each, 0n);

/** The group's Redeem: each resolved question's parts, sent as one batch per question from the trade wallet (A4). */
export function GroupRedeemPopup({
  members,
  indexerBehind,
}: {
  /** In group order. */
  members: readonly GroupRedeemMember[];
  /** The indexer trails the chain or is unread; sends wait for it, as the group's Predict does. */
  indexerBehind: boolean;
}) {
  const anyResolved = members.some((member) => member.resolved);
  const redeem = useGroupRedeem(members, anyResolved);
  const [isOpen, setIsOpen] = useState(false);
  const [redeemed, setRedeemed] = useState<bigint>();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const sends = redeem.sends;
  const entries = Object.entries(sends ?? {});
  const finished = !redeem.isRunning && entries.length > 0;
  const allDone = finished && entries.every(([, send]) => send.state === "done");
  const doneTotal = sumOf(entries.flatMap(([, send]) => (send.state === "done" ? [send.payout] : [])));

  useEffect(() => {
    if (allDone) titleRef.current?.focus();
  }, [allDone]);

  if (!anyResolved) return null;
  if (!redeem.owner) {
    return redeem.isWrongChain ? (
      <div className="ml-auto">
        <EnsureChain>
          <Button text="Redeem" onPress={() => undefined} />
        </EnsureChain>
      </div>
    ) : null;
  }

  const read = redeem.data;
  const plans = read?.plan.members ?? [];
  const planOf = (id: string) => plans.find((plan) => plan.sessionId === id);
  const redeemable = plans.filter((plan) => plan.tx !== null);
  const total = sumOf(redeemable.map((plan) => plan.payout));
  const open = members.filter((member) => !member.resolved);
  const failedReads = members.filter((member) => member.unread || read?.failed.includes(member.id));
  const current = entries.find(([, send]) => BUSY[send.state] !== undefined)?.[1];
  const firstFailure = entries.find(([, send]) => send.state === "failed")?.[1].failure;
  const canClose = !redeem.isRunning;

  const status: PopupStatusLine | null = allDone
    ? { text: `Redeemed ${payoutText(doneTotal)} to your trade wallet.`, tone: "neutral" }
    : finished && firstFailure
      ? {
          text: `${doneTotal > 0n ? `Redeemed ${payoutText(doneTotal)}. ` : ""}${firstFailure.text}`,
          tone: firstFailure.tone,
        }
      : indexerBehind && !redeem.isRunning && redeemable.length > 0
        ? redeem.indexerUnread
          ? { text: "Could not check that the market data is current. Trying again…", tone: "error" }
          : { text: "Waiting for the market data to catch up with the chain.", tone: "neutral", waiting: true }
        : null;

  const start = () => void redeem.redeem(redeemable);

  const openPopup = () => {
    if (!redeem.isRunning) redeem.forget();
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    if (allDone) setRedeemed(doneTotal);
    if (!redeem.isRunning) redeem.forget();
  };

  const listed = members.flatMap((member) => {
    const plan = planOf(member.id);
    const send = sends?.[member.id];
    return plan && (plan.parts.length > 0 || plan.waiting.length > 0 || send) ? [{ member, plan, send }] : [];
  });

  return (
    <>
      {redeem.isError || (read?.failed.length ?? 0) > 0 ? (
        <div className="flex w-full flex-wrap items-center gap-3">
          <p className="type-label text-fs-text-secondary">
            {redeem.isError || plans.length === 0
              ? READ_FAILED_COPY
              : "Could not read what your trade wallet can redeem in some questions."}
          </p>
          <Button small variant="secondary" text="Read again" onPress={() => void redeem.refetch()} />
        </div>
      ) : null}
      {redeemable.length > 0 || redeem.isRunning ? (
        <div className="ml-auto">
          <Button text={total > 0n ? `Redeem ${payoutText(total)}` : "Redeem"} onPress={openPopup} />
        </div>
      ) : redeemed !== undefined ? (
        <p className="type-label text-fs-text-secondary ml-auto tabular-nums">Redeemed {payoutText(redeemed)}</p>
      ) : null}
      <Modal
        ariaLabel="Redeem"
        isOpen={isOpen}
        isDismissable={canClose}
        onOpenChange={(next) => (next || !canClose ? undefined : close())}
        className={POPUP_FRAME}
      >
        <div className="landscape-phone:overflow-y-auto relative flex min-h-0 w-full flex-col">
          <div className="bg-fs-surface landscape-phone:sticky landscape-phone:top-0 landscape-phone:z-20 mb-2 flex h-8 shrink-0 items-center justify-between">
            <h2
              ref={titleRef}
              tabIndex={-1}
              className="text-fs-popup-text rounded-fs-control text-lg font-semibold tracking-[-0.01em]"
            >
              {allDone ? "Redeemed" : "Redeem"}
            </h2>
            <PopupCloseButton isDisabled={!canClose} onPress={close} />
          </div>

          <ScrollFade
            className="landscape-phone:min-h-0 landscape-phone:flex-none min-h-24 w-full"
            cue="More below"
            cueTone="border-(--fs-popup-line) text-fs-popup-text-2"
            cueLift={status ? 2 : 3}
            cueDrop={status ? 3 : 6}
            minOverflow={1}
            fadeSize={40}
          >
            <div data-testid="redeem-body" className="flex flex-col gap-2 pt-2 pb-2 short:pt-1">
              {listed.map(({ member, plan, send }) => (
                <MemberParts key={member.id} member={member} plan={plan} send={send} />
              ))}
              {failedReads.map((member) => (
                <p key={member.id} className="text-fs-popup-text-2 px-1 text-xs leading-4 text-pretty">
                  Could not read {member.title ?? "one question"}.
                </p>
              ))}
              {open.length > 0 ? (
                <p className="text-fs-popup-text-2 px-1 text-xs leading-4 text-pretty">
                  {open.length === 1
                    ? `${open[0]!.title ?? "One question"}: waiting for result`
                    : `${open.length} questions waiting for their result`}
                </p>
              ) : null}
              {listed.length === 0 && !redeem.isPending ? (
                <p className="text-fs-popup-text-2 px-1 text-sm">Nothing left to redeem in this group.</p>
              ) : null}
            </div>
          </ScrollFade>

          <StatusCallout status={status} />

          <div className="predict-footer bg-fs-surface landscape-phone:pb-2 sticky bottom-0 flex gap-2 pt-2 pb-4 short:pb-3">
            {redeem.isRunning ? (
              <PopupButton text="Redeem" busyText={BUSY[current?.state ?? "checking"]} isDisabled onPress={start} />
            ) : allDone || redeemable.length === 0 ? (
              <PopupButton text="Done" isDisabled={false} onPress={close} />
            ) : (
              <PopupButton
                text={finished ? "Try again" : "Redeem"}
                isDisabled={redeem.isFetching || indexerBehind}
                onPress={start}
              />
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}

/** One question's parts and waiting options, with where its batch is once Redeem was pressed. */
function MemberParts({
  member,
  plan,
  send,
}: {
  member: GroupRedeemMember;
  plan: GroupRedeemMemberPlan;
  send: MemberSend | undefined;
}) {
  const nameOf = (market: Address) =>
    member.parentMarket
      ? partName(market, member.parentMarket, [...member.options], member.parentInvalid)
      : { name: market };
  return (
    <div className="flex flex-col gap-1">
      {plan.parts.length > 0 || plan.waiting.length > 0 ? (
        <WalletParts
          label={member.title ?? "A question"}
          parts={plan.parts}
          waiting={plan.waiting}
          nameOf={nameOf}
          options={[...member.options]}
        />
      ) : (
        <p className="text-fs-popup-text px-1 text-sm font-semibold">{member.title ?? "A question"}</p>
      )}
      {send ? (
        <p
          data-testid={`redeem-send-${member.id}`}
          className={
            send.state === "failed"
              ? "text-fs-tone-error-text px-1 text-xs leading-4 text-pretty"
              : "text-fs-popup-text-2 px-1 text-xs leading-4 text-pretty tabular-nums"
          }
        >
          {send.state === "failed"
            ? (send.failure?.text ?? "Not redeemed.")
            : send.state === "done"
              ? `${payoutText(send.payout)} redeemed to your trade wallet.`
              : SEND_TEXT[send.state]}
        </p>
      ) : null}
    </div>
  );
}

import { classifyTxError, type FlowTx } from "@foresight/tx-orchestrator";
import { isAddressEqual, type Address } from "viem";

import type { GroupRedeemRead } from "@/features/resolution/api/getGroupTradeWalletRedeem";
import type { GroupRedeemMemberPlan } from "@/features/resolution/redeem/groupPlan";
import { assertRedeemBatchAllowed } from "@/features/resolution/redeem/tradeWalletBatchAllowed";

import type { PopupStatusLine } from "@/components/ui/StatusGlyph";

import {
  RedeemPlanChangedError,
  tradeRedeemFailure,
  type TradeRedeemStage,
} from "@/app/market/[parentMarket]/_components/useTradeWalletRedeem";

/** Where one member's batch is. `skipped`: an earlier member's wallet refusal ended the press before it. */
export type MemberSendState = "queued" | TradeRedeemStage | "done" | "failed" | "skipped";

export interface MemberSend {
  state: MemberSendState;
  /** sDAI base units, as shown when Redeem was pressed. */
  payout: bigint;
  failure?: PopupStatusLine;
}

export type MemberSends = Readonly<Record<string, MemberSend>>;

/** A member's fresh plan is the one shown when it plans the same batch and the same payouts (R6). */
export const sameMemberPlan = (shown: GroupRedeemMemberPlan, fresh: GroupRedeemMemberPlan | undefined): boolean =>
  fresh !== undefined &&
  shown.tx !== null &&
  fresh.tx !== null &&
  isAddressEqual(shown.tx.to, fresh.tx.to) &&
  shown.tx.data === fresh.tx.data &&
  shown.payout === fresh.payout &&
  shown.parts.length === fresh.parts.length &&
  shown.parts.every(
    (part, index) =>
      isAddressEqual(part.market, fresh.parts[index]!.market) && part.payout === fresh.parts[index]!.payout,
  );

/**
 * Sends each shown member's batch in group order, one at a time (A4). Before each, the group is read again: the
 * member's batch must be the one shown (R6) and keep to the allow-list against its own session's markets (R8). A
 * member that stops leaves the rest to go on, except a refusal in the wallet, which ends the press.
 */
export async function sendGroupRedeem(args: {
  shown: readonly GroupRedeemMemberPlan[];
  owner: Address;
  chainId: number;
  read: () => Promise<GroupRedeemRead>;
  send: (tx: FlowTx, onStage: (stage: TradeRedeemStage) => void) => Promise<unknown>;
  onChange: (sends: MemberSends) => void;
}): Promise<MemberSends> {
  const queue = args.shown.filter((member) => member.tx !== null);
  let sends: MemberSends = Object.fromEntries(
    queue.map((member) => [member.sessionId, { state: "queued", payout: member.payout }]),
  );
  const set = (id: string, patch: Partial<MemberSend>) => {
    sends = { ...sends, [id]: { ...sends[id]!, ...patch } };
    args.onChange(sends);
  };
  args.onChange(sends);

  for (const [position, shown] of queue.entries()) {
    const id = shown.sessionId;
    // TypeScript does not narrow across the callback's writes (microsoft/TypeScript#9998)
    let stage = "checking" as TradeRedeemStage;
    set(id, { state: stage });
    try {
      const fresh = await args.read();
      if (fresh.failed.includes(id)) throw new Error(`Could not read member ${id}.`, { cause: fresh.reasons?.[id] });
      const now = fresh.plan.members.find((member) => member.sessionId === id);
      if (!sameMemberPlan(shown, now)) throw new RedeemPlanChangedError();
      assertRedeemBatchAllowed({ tx: now!.tx!, chainId: args.chainId, account: args.owner, scope: fresh.scopes[id]! });
      await args.send(now!.tx!, (next) => {
        stage = next;
        set(id, { state: next });
      });
      set(id, { state: "done" });
    } catch (error) {
      if (stage === "checking" && !(error instanceof RedeemPlanChangedError))
        console.error(`Group redeem could not check member ${id}:`, error);
      set(id, { state: "failed", failure: tradeRedeemFailure(error, stage) });
      if (stage === "signing" && classifyTxError(error) === "rejected") {
        for (const later of queue.slice(position + 1)) set(later.sessionId, { state: "skipped" });
        break;
      }
    }
  }
  return sends;
}

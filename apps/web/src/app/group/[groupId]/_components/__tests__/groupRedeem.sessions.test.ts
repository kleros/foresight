import type { FlowTx } from "@foresight/tx-orchestrator";
import { UserRejectedRequestError } from "viem";
import { describe, expect, it, vi } from "vitest";

import type { GroupRedeemRead } from "@/features/resolution/api/getGroupTradeWalletRedeem";
import { CHAIN_ID, member, openSession, OWNER, twoWinners } from "@/features/resolution/redeem/__tests__/support/group";
import { planGroupTradeWalletRedeem, type GroupRedeemMember } from "@/features/resolution/redeem/groupPlan";
import type { RedeemScope } from "@/features/resolution/redeem/tradeWalletBatchAllowed";

import { NOT_SENT_COPY, RedeemPlanChangedError } from "@/app/market/[parentMarket]/_components/useTradeWalletRedeem";

import { sendGroupRedeem, type MemberSends } from "../groupRedeem";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

/** A4: one batch per resolved member, each read again and guarded on its own, a stop in one leaving the rest. */

function scopeOf(each: GroupRedeemMember): RedeemScope {
  const children: RedeemScope["children"] = {};
  for (const [option, holdings] of Object.entries(each.childTokens)) {
    const child = each.resolution.children[Number(option)];
    if (child?.deployed && holdings)
      children[Number(option)] = { market: child.market, tokens: holdings.map((h) => h.token) };
  }
  return {
    collateral: each.collateral,
    parentMarket: each.parentMarket,
    parentTokens: each.parentTokens.map(({ token }) => token),
    children,
  };
}

const emptied = (each: GroupRedeemMember): GroupRedeemMember => ({
  ...each,
  parentTokens: each.parentTokens.map((holding) => ({ ...holding, balance: 0n })),
  childTokens: Object.fromEntries(
    Object.entries(each.childTokens).map(([option, row]) => [option, row!.map((h) => ({ ...h, balance: 0n }))]),
  ),
});

/** A chain where a landed batch empties its member, and the group read plans what is left. */
function world(members: GroupRedeemMember[]) {
  const live = [...members];
  const sent: FlowTx[] = [];
  let reads = 0;
  const hooks = {
    failRead: (_id: string, _read: number) => false,
    scopeOf: (each: GroupRedeemMember) => scopeOf(each),
    beforeRead: (_read: number) => {},
    sendError: (_tx: FlowTx, _index: number): unknown => undefined,
  };
  const read = (): Promise<GroupRedeemRead> => {
    reads += 1;
    hooks.beforeRead(reads);
    const failed = live.filter((each) => hooks.failRead(each.sessionId, reads)).map(({ sessionId }) => sessionId);
    const planned = live.filter((each) => !failed.includes(each.sessionId));
    return Promise.resolve({
      plan: planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members: planned }),
      scopes: Object.fromEntries(planned.map((each) => [each.sessionId, hooks.scopeOf(each)])),
      failed,
    });
  };
  const send = async (tx: FlowTx, onStage: (stage: "signing" | "confirming") => void) => {
    onStage("signing");
    const error = hooks.sendError(tx, sent.length);
    if (error) throw error;
    sent.push(tx);
    onStage("confirming");
    const owner = live.findIndex(
      (each) =>
        planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members: [each] }).members[0]!.tx?.data ===
        tx.data,
    );
    live[owner] = emptied(live[owner]!);
    await Promise.resolve();
  };
  const shown = () => planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members: live }).members;
  return { live, sent, read, send, hooks, shown };
}

const run = (w: ReturnType<typeof world>, shown = w.shown()) => {
  const seen: MemberSends[] = [];
  const done = sendGroupRedeem({
    shown,
    owner: OWNER,
    chainId: CHAIN_ID,
    read: w.read,
    send: w.send,
    onChange: (sends) => seen.push(sends),
  });
  return { done, seen };
};

const states = (sends: MemberSends) => Object.fromEntries(Object.entries(sends).map(([id, send]) => [id, send.state]));

describe("sendGroupRedeem", () => {
  it("sends one batch per resolved member, in group order, each the batch shown for it", async () => {
    const w = world([member(twoWinners(0)), member(openSession(1)), member(twoWinners(2))]);
    const shown = w.shown();

    const sends = await run(w, shown).done;

    expect(w.sent).toEqual([shown[0]!.tx, shown[2]!.tx]);
    expect(states(sends)).toEqual({ "20": "done", "22": "done" });
    expect(sends["20"]!.payout).toBe(shown[0]!.payout);
  });

  it("walks each member through checking, signing and confirming before the next is read", async () => {
    const w = world([member(twoWinners(0)), member(twoWinners(1))]);

    const { done, seen } = run(w);
    await done;

    expect(seen.map((sends) => `${sends["20"]!.state}/${sends["21"]!.state}`)).toEqual([
      "queued/queued",
      "checking/queued",
      "signing/queued",
      "confirming/queued",
      "done/queued",
      "done/checking",
      "done/signing",
      "done/confirming",
      "done/done",
    ]);
  });

  it("goes on to the next member after one reverts", async () => {
    const w = world([member(twoWinners(0)), member(twoWinners(1))]);
    const shown = w.shown();
    w.hooks.sendError = (tx) => (tx.data === shown[0]!.tx!.data ? new Error("Transaction reverted.") : undefined);

    const sends = await run(w, shown).done;

    expect(w.sent).toEqual([shown[1]!.tx]);
    expect(states(sends)).toEqual({ "20": "failed", "21": "done" });
    expect(sends["20"]!.failure?.tone).toBe("error");
  });

  it("ends the press when the wallet refuses a batch, sending none after it", async () => {
    const w = world([member(twoWinners(0)), member(twoWinners(1)), member(twoWinners(2))]);
    const shown = w.shown();
    w.hooks.sendError = (tx) =>
      tx.data === shown[1]!.tx!.data ? new UserRejectedRequestError(new Error("User denied.")) : undefined;

    const sends = await run(w, shown).done;

    expect(w.sent).toEqual([shown[0]!.tx]);
    expect(states(sends)).toEqual({ "20": "done", "21": "failed", "22": "skipped" });
  });

  it("does not send a member whose balances changed since the review, and sends the others (R6)", async () => {
    const w = world([member(twoWinners(0)), member(twoWinners(1))]);
    const shown = w.shown();
    w.hooks.beforeRead = (read) => {
      if (read === 1)
        w.live[0] = {
          ...w.live[0]!,
          parentTokens: w.live[0]!.parentTokens.map((h) => ({ ...h, balance: h.balance / 2n })),
        };
    };

    const sends = await run(w, shown).done;

    expect(w.sent).toEqual([shown[1]!.tx]);
    expect(sends["20"]!.failure?.text).toBe(new RedeemPlanChangedError().message);
    expect(sends["21"]!.state).toBe("done");
  });

  it("does not send a batch that departs from its own session's markets (R8)", async () => {
    const members = [member(twoWinners(0)), member(twoWinners(1))];
    const w = world(members);
    const shown = w.shown();
    w.hooks.scopeOf = (each) => scopeOf(each.sessionId === "20" ? members[1]! : each);

    const sends = await run(w, shown).done;

    expect(w.sent).toEqual([shown[1]!.tx]);
    expect(sends["20"]!.failure).toEqual({ text: NOT_SENT_COPY, tone: "error" });
  });

  it("does not send a member whose read failed, and says nothing was sent", async () => {
    const w = world([member(twoWinners(0)), member(twoWinners(1))]);
    const shown = w.shown();
    w.hooks.failRead = (id) => id === "21";

    const sends = await run(w, shown).done;

    expect(w.sent).toEqual([shown[0]!.tx]);
    expect(sends["21"]!.state).toBe("failed");
    expect(sends["21"]!.failure?.text).toMatch(/Nothing was sent/);
  });

  it("sends nothing and lists nothing where no member has a batch", async () => {
    const w = world([member(openSession(0)), member(openSession(1))]);

    const sends = await run(w).done;

    expect(w.sent).toEqual([]);
    expect(sends).toEqual({});
  });
});

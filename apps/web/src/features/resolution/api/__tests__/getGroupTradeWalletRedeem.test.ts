import type { PublicClient } from "viem";
import { describe, expect, it, vi } from "vitest";

import {
  CHAIN_ID,
  member,
  OWNER,
  tradeWalletOf,
  twoWinners,
} from "@/features/resolution/redeem/__tests__/support/group";

import { readGroupTradeWalletRedeem } from "../getGroupTradeWalletRedeem";
import { readRedeemInput } from "../getTradeWalletRedeem";

vi.mock("../getTradeWalletRedeem", () => ({ readRedeemInput: vi.fn() }));

const FACTORY = "0x5f00000000000000000000000000000000000000" as const;
const key = (id: number) => ({ id: `${20 + id}`, session: { sessionFactory: FACTORY, sessionId: BigInt(20 + id) } });

describe("readGroupTradeWalletRedeem", () => {
  it("reads every member's balances in the owner's trade wallet and plans one batch per member", async () => {
    const members = [member(twoWinners(0)), member(twoWinners(1))];
    vi.mocked(readRedeemInput).mockImplementation((_client, { sessionId }) => {
      const { sessionId: _id, ...input } = members[Number(sessionId) - 20]!;
      return Promise.resolve({
        input: { ...input, chainId: CHAIN_ID, owner: OWNER },
        scope: { collateral: input.collateral, parentMarket: input.parentMarket, parentTokens: [], children: {} },
      });
    });

    const read = await readGroupTradeWalletRedeem({} as PublicClient, {
      chainId: CHAIN_ID,
      owner: OWNER,
      members: [key(0), key(1)],
    });

    expect(vi.mocked(readRedeemInput).mock.calls.map((call) => call[2])).toEqual([
      tradeWalletOf(OWNER),
      tradeWalletOf(OWNER),
    ]);
    expect(read.failed).toEqual([]);
    expect(read.plan.members.map(({ sessionId }) => sessionId)).toEqual(["20", "21"]);
    expect(read.plan.members.every(({ tx }) => tx !== null)).toBe(true);
    expect(Object.keys(read.scopes)).toEqual(["20", "21"]);
  });

  it("leaves out a member whose read fails and plans the others (R1)", async () => {
    const resolved = member(twoWinners(0));
    vi.mocked(readRedeemInput).mockImplementation((_client, { sessionId }) => {
      if (sessionId === 21n) return Promise.reject(new Error("rpc down"));
      const { sessionId: _id, ...input } = resolved;
      return Promise.resolve({
        input: { ...input, chainId: CHAIN_ID, owner: OWNER },
        scope: { collateral: input.collateral, parentMarket: input.parentMarket, parentTokens: [], children: {} },
      });
    });

    const read = await readGroupTradeWalletRedeem({} as PublicClient, {
      chainId: CHAIN_ID,
      owner: OWNER,
      members: [key(0), key(1)],
    });

    expect(read.failed).toEqual(["21"]);
    expect(read.plan.members.map(({ sessionId }) => sessionId)).toEqual(["20"]);
    expect(read.scopes["21"]).toBeUndefined();
  });
});

import type { PublicClient } from "viem";
import { describe, expect, it, vi } from "vitest";

import { CHAIN_ID, member, OWNER, twoWinners } from "@/features/resolution/redeem/__tests__/support/group";

import { readGroupTradeWalletRedeem } from "../getGroupTradeWalletRedeem";
import { readRedeemInput } from "../getTradeWalletRedeem";

vi.mock("../getTradeWalletRedeem", () => ({ readRedeemInput: vi.fn() }));

const FACTORY = "0x5f00000000000000000000000000000000000000" as const;
const key = (id: number) => ({ id: `${20 + id}`, session: { sessionFactory: FACTORY, sessionId: BigInt(20 + id) } });

describe("readGroupTradeWalletRedeem on a member whose read fails", () => {
  it("keeps the rejection's reason beside the failed member's id", async () => {
    const rpcDown = new Error("rpc down");
    const resolved = member(twoWinners(0));
    vi.mocked(readRedeemInput).mockImplementation((_client, { sessionId }) => {
      if (sessionId === 21n) return Promise.reject(rpcDown);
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
    expect(read.reasons).toEqual({ "21": rpcDown });
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { CHAIN_ID, member, OWNER, twoWinners } from "@/features/resolution/redeem/__tests__/support/group";
import { planGroupTradeWalletRedeem } from "@/features/resolution/redeem/groupPlan";

import { sendGroupRedeem } from "../groupRedeem";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

describe("a group redeem whose member read fails at the check", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs the read's reason and keeps the read-failed copy", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const shown = planGroupTradeWalletRedeem({
      chainId: CHAIN_ID,
      owner: OWNER,
      members: [member(twoWinners(0))],
    }).members;
    const rpcDown = new Error("rpc down");
    const send = vi.fn();

    const sends = await sendGroupRedeem({
      shown,
      owner: OWNER,
      chainId: CHAIN_ID,
      read: () =>
        Promise.resolve({
          plan: planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members: [] }),
          scopes: {},
          failed: ["20"],
          reasons: { "20": rpcDown },
        }),
      send,
      onChange: () => {},
    });

    expect(send).not.toHaveBeenCalled();
    expect(sends["20"]!.failure?.text).toBe("Could not read your trade wallet. Nothing was sent; try again.");
    const causes = logged.mock.calls.map((call) => (call[1] instanceof Error ? call[1].cause : undefined));
    expect(causes).toContain(rpcDown);
  });
});

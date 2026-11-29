import { UserRejectedRequestError } from "viem";
import { describe, expect, it } from "vitest";

import { walletDeclined } from "../walletDeclined";

const coded = (message: string, code: unknown, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(message), { code, ...extra });

describe("A failed send that certainly broadcast nothing", () => {
  it.each<[string, unknown]>([
    ["an uncoded wallet decline", new Error("User rejected the request.")],
    ["EIP-1193 4001", coded("Request denied.", 4001)],
    ["ethers' ACTION_REJECTED", coded("user rejected action", "ACTION_REJECTED")],
    ["viem's named rejection", new UserRejectedRequestError(new Error("denied"))],
    ["4001 under a wrapper that carries no code", new Error("Send failed", { cause: coded("User denied.", 4001) })],
    ["4001 under an internal-error wrapper", coded("Internal JSON-RPC error.", -32603, { cause: coded("x", 4001) })],
    ["decline wording from the wallet", new Error("Transaction was cancelled by the user")],
  ])("is %s", (_what, error) => {
    expect(walletDeclined(error)).toBe(true);
  });
});

describe("A failed send that may have broadcast", () => {
  it.each<[string, unknown]>([
    ["an upstream node refusing, coded -32603", coded("Request rejected by upstream RPC.", -32603)],
    ["an internal RPC error", coded("Internal JSON-RPC error.", -32603)],
    ["decline wording under an RPC code", coded("User rejected the request.", -32603)],
    ["a timeout", Object.assign(new Error("The request timed out."), { name: "TimeoutError" })],
    [
      "insufficient funds",
      Object.assign(new Error("The total cost of executing this transaction exceeds the balance of the account."), {
        name: "InsufficientFundsError",
      }),
    ],
    ["a fetch failure", new TypeError("fetch failed")],
    ["a request rejected with no user in it", new Error("Request rejected")],
    ["a non-error", "boom"],
  ])("is %s", (_what, error) => {
    expect(walletDeclined(error)).toBe(false);
  });
});

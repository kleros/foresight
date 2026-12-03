import { createPublicClient, custom, RpcRequestError, type Address } from "viem";
import { describe, expect, it } from "vitest";

import { abi as erc20Abi } from "../../abis/Erc20";
import { isContractRefusal } from "../../src/utils/contracts/contractRefusal";

const TOKEN = "0x0000000000000000000000000000000000000001" as Address;

/** What the real client throws for a node answering `error`, so the shapes are viem's own. */
async function thrownFor(error: { code: number; message: string; data?: unknown }): Promise<unknown> {
  const client = createPublicClient({
    transport: custom({
      request: async () => {
        throw new RpcRequestError({ body: {}, url: "http://rpc.test", error });
      },
    }),
  });

  return client.readContract({ address: TOKEN, abi: erc20Abi, functionName: "decimals" }).then(
    () => {
      throw new Error("the read was supposed to fail");
    },
    (thrown: unknown) => thrown,
  );
}

const HARDHAT_NO_REASON = "Error: Transaction reverted without a reason string";

describe("isContractRefusal on a node's -32603", () => {
  it.each([
    ["a plain string as data", { code: -32603, message: "Internal error", data: "upstream timeout" }],
    ["a stack trace as data", { code: -32603, message: "Internal error", data: "System.TimeoutException: timed out" }],
    [
      "data text that says revert",
      { code: -32603, message: "Internal error", data: "execution reverted: header not found" },
    ],
    [
      "a message that says revert and no data",
      { code: -32603, message: "upstream timed out, will revert to fallback" },
    ],
    ["empty data and no revert message", { code: -32603, message: "Internal error", data: "0x" }],
    ["data too short for a selector", { code: -32603, message: "Internal error", data: "0x1234" }],
  ])("is not a refusal for %s", async (_, error) => {
    expect(isContractRefusal(await thrownFor(error))).toBe(false);
    expect(isContractRefusal(await thrownFor(error), { deployed: true })).toBe(false);
  });

  it("is a refusal with revert data an ABI does not name", async () => {
    expect(isContractRefusal(await thrownFor({ code: -32603, message: "Internal error", data: "0xdeadbeef" }))).toBe(
      true,
    );
  });

  it("is a refusal in hardhat's shape for a revert without revert data", async () => {
    for (const message of [
      HARDHAT_NO_REASON,
      "Error: Transaction reverted: function selector was not recognized and there's no fallback function",
      "Transaction reverted without a reason string",
    ]) {
      const error = { code: -32603, message, data: { message, data: "0x" } };
      expect(isContractRefusal(await thrownFor(error)), message).toBe(true);
    }
  });

  it("is not a refusal with hardhat's message but no revert data", async () => {
    expect(isContractRefusal(await thrownFor({ code: -32603, message: HARDHAT_NO_REASON }))).toBe(false);
  });
});

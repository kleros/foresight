import type { Address } from "viem";
import { describe, expect, it } from "vitest";

import { reportsAtomicBatching } from "../walletAnswers";

const GNOSIS = 100;
const owner: Address = "0x00000000000000000000000000000000000000a1";

const answering = (answer: unknown) => ({ request: async () => answer });
const refusing = (code: number) => ({
  request: async () => {
    throw Object.assign(new Error("Refused"), { code });
  },
});

describe("reportsAtomicBatching", () => {
  it.each([
    ["supported", { "0x64": { atomic: { status: "supported" } } }, true],
    ["ready", { "0x64": { atomic: { status: "ready" } } }, true],
    ["unsupported", { "0x64": { atomic: { status: "unsupported" } } }, false],
    ["no atomic capability", { "0x64": { paymasterService: { supported: true } } }, false],
    ["atomic batching only for another chain", { "0x1": { atomic: { status: "ready" } } }, false],
  ])("reads a wallet that reports %s", async (_, answer, batches) => {
    await expect(reportsAtomicBatching(answering(answer), owner, GNOSIS)).resolves.toBe(batches);
  });

  it("matches the chain id whatever the case of its hex digits", async () => {
    const arbitrum = 42_161;

    await expect(
      reportsAtomicBatching(answering({ "0xA4B1": { atomic: { status: "ready" } } }), owner, arbitrum),
    ).resolves.toBe(true);
  });

  it.each([4200, -32601])(
    "reads a wallet that does not support wallet_getCapabilities (%i) as not batching",
    async (code) => {
      await expect(reportsAtomicBatching(refusing(code), owner, GNOSIS)).resolves.toBe(false);
    },
  );

  it("throws when the wallet fails to answer", async () => {
    await expect(reportsAtomicBatching(refusing(-32603), owner, GNOSIS)).rejects.toThrow();
  });

  it.each([
    ["no answer", undefined],
    ["null", null],
    ["a string", "ready"],
    ["a list", [{ atomic: { status: "ready" } }]],
    ["a chain entry that is not an object", { "0x64": "ready" }],
    ["a null chain entry", { "0x64": null }],
    ["an atomic capability that is not an object", { "0x64": { atomic: "ready" } }],
    ["an unknown atomic status", { "0x64": { atomic: { status: "READY" } } }],
    ["an atomic status that is not a string", { "0x64": { atomic: { status: 1 } } }],
  ])("throws rather than reading %s as not batching", async (_, answer) => {
    await expect(reportsAtomicBatching(answering(answer), owner, GNOSIS)).rejects.toThrow();
  });
});

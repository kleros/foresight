import type { FlowTx } from "@foresight/tx-orchestrator";
import * as v from "valibot";
import { isAddressEqual, numberToHex, type Address, type Hex } from "viem";

/** EIP-5792's error for a batch id the wallet does not know. */
export const UNKNOWN_BUNDLE = 5730;

export const errorCode = (error: unknown) =>
  typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;

/**
 * Wallet answers to a send request that leave no prompt open and nothing signed: EIP-1193 unauthorized and
 * unsupported method, JSON-RPC method not found and invalid params, EIP-1474 execution reverted, and EIP-5792's
 * refusals that create no bundle (5700, 5710, 5740, 5750, 5760). Not a disconnect (4900, 4901), after which the
 * wallet may have signed, nor 5720, a duplicate id the wallet already holds.
 */
export const NO_PROMPT_CODES: ReadonlySet<unknown> = new Set([
  4100, 4200, -32601, -32602, 3, 5700, 5710, 5740, 5750, 5760,
]);

/** WalletConnect's USER_REJECTED, the code its relay answers a declined request with. */
const WALLETCONNECT_USER_REJECTED = 5000;

function inChain(error: unknown, test: (link: unknown) => boolean): boolean {
  for (let link = error, depth = 0; link && depth < 8; depth += 1) {
    if (test(link)) return true;
    link = typeof link === "object" ? (link as { cause?: unknown }).cause : undefined;
  }
  return false;
}

export const walletConnectRejection = (error: unknown) =>
  inChain(error, (link) => errorCode(link) === WALLETCONNECT_USER_REJECTED);

export const answeredWithoutPrompt = (error: unknown) => inChain(error, (link) => NO_PROMPT_CODES.has(errorCode(link)));

/** EIP-5792's refusals of a batch the wallet cannot send as asked; the same calls can still be sent one by one. */
const BATCH_REFUSAL_CODES: ReadonlySet<unknown> = new Set([5700, 5710, 5740, 5750, 5760]);

export const refusedAsBatch = (error: unknown) => inChain(error, (link) => BATCH_REFUSAL_CODES.has(errorCode(link)));

const EIP1193_UNSUPPORTED_METHOD = 4200;
const JSON_RPC_METHOD_NOT_FOUND = -32601;

const unsupportedMethod = (error: unknown) =>
  inChain(
    error,
    (link) => errorCode(link) === EIP1193_UNSUPPORTED_METHOD || errorCode(link) === JSON_RPC_METHOD_NOT_FOUND,
  );

const Eip5792Capabilities = v.record(
  v.pipe(v.string(), v.regex(/^0x[0-9a-f]+$/i)),
  v.looseObject({
    atomic: v.optional(v.looseObject({ status: v.picklist(["supported", "ready", "unsupported"]) })),
  }),
);

/**
 * Whether `wallet` reports atomic batching for `chainId` (EIP-5792 v2). A wallet without wallet_getCapabilities does
 * not batch; any other failure to answer, or an answer outside EIP-5792, throws.
 */
export async function reportsAtomicBatching(
  wallet: { request(args: { method: string; params?: unknown }): Promise<unknown> },
  account: Address,
  chainId: number,
) {
  const chain = numberToHex(chainId);
  let answer: unknown;
  try {
    answer = await wallet.request({ method: "wallet_getCapabilities", params: [account, [chain]] });
  } catch (error) {
    if (unsupportedMethod(error)) return false;
    throw error;
  }
  const capabilities = v.parse(Eip5792Capabilities, answer);
  const status = Object.entries(capabilities).find(([key]) => key.toLowerCase() === chain)?.[1]?.atomic?.status;
  return status === "supported" || status === "ready";
}

/** Whether a mined call is `tx`, by target, calldata and native value. */
export const sameCall = (mined: { to: Address; input: Hex; value: bigint }, tx: FlowTx) =>
  isAddressEqual(mined.to, tx.to) && mined.input === (tx.data ?? "0x") && mined.value === (tx.value ?? 0n);

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });

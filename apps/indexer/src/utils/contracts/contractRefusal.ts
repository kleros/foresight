import { ContractFunctionRevertedError, ContractFunctionZeroDataError } from "viem";

/** EIP-1474 "execution reverted". viem also reads -32603 as a revert, which nodes return for their own failures. */
const EXECUTION_REVERTED = 3;

/** Revert data carrying at least a 4-byte error selector. viem copies a -32603's `data` into `raw` unchecked. */
const REVERT_DATA = /^0x(?:[0-9a-f]{2}){4,}$/i;

/** Hardhat's -32603 for a revert without revert data, which it sends with data `0x`. */
const HARDHAT_REVERT = /^(?:Error: )?Transaction reverted\b/;

/**
 * True when the contract itself refused, a permanent fact safe to cache: code 3, revert data with a selector, hardhat's
 * empty revert, or no code behind the call. `deployed` marks an address seen deployed, where no code is a lagging node.
 */
export function isContractRefusal(error: unknown, { deployed = false } = {}): boolean {
  let reverted: ContractFunctionRevertedError | undefined;
  let revertCode = false;
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof ContractFunctionZeroDataError) return !deployed;
    if (cause instanceof ContractFunctionRevertedError) reverted ??= cause;
    if ("code" in cause && cause.code === EXECUTION_REVERTED) revertCode = true;
  }
  if (reverted === undefined) return false;
  if (revertCode || reverted.data !== undefined) return true;
  if (reverted.raw === undefined) return false;

  return REVERT_DATA.test(reverted.raw) || (reverted.raw === "0x" && HARDHAT_REVERT.test(reverted.reason ?? ""));
}

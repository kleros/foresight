import { ContractFunctionRevertedError, ContractFunctionZeroDataError } from "viem";

/** EIP-1474 "execution reverted". viem also reads -32603 as a revert, which nodes return for their own failures. */
const EXECUTION_REVERTED = 3;

/**
 * True when the contract itself refused, a permanent fact safe to cache: a revert with revert data, code 3 or a
 * revert message, or no code behind the call. `deployed` marks an address seen deployed, where no code is a lagging node.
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

  return revertCode || (reverted.raw !== undefined && reverted.raw !== "0x") || /revert/i.test(reverted.reason ?? "");
}

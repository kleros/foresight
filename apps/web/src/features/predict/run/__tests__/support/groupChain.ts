import type { FlowTx, TxGateway } from "@foresight/tx-orchestrator";
import {
  decodeFunctionData,
  isAddressEqual,
  parseAbi,
  UserRejectedRequestError,
  type Address,
  type Hash,
  type Hex,
  type TransactionReceipt,
} from "viem";

import { tradeExecutorAbi } from "@/config/contracts";

import {
  ALGEBRA_ROUTER_ABI,
  addresses,
  fakeReader,
  landedTx,
  VAULT_RATE,
  WAD,
} from "../../../flow/__tests__/support/fakes";
import type { GroupMember } from "../../../flow/group";
import type { LandedTx, OptionChainState, PredictOption } from "../../../flow/types";

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);
const EXECUTE = parseAbi(["function execute(address to, bytes data, uint256 amount, address outputToken)"]);
const ROUTER = parseAbi([
  "function splitPosition(address collateralToken, address market, uint256 amount)",
  "function mergePositions(address collateralToken, address market, uint256 amount)",
  "function splitFromBase(address market) payable",
]);
const APPROVE = parseAbi(["function approve(address spender, uint256 amount)"]);

/** The calls inside a trade-wallet batch; none for any other transaction. */
export function batchCalls(tx: FlowTx): { to: Address; data: Hex; value: bigint }[] {
  if (!isAddressEqual(tx.to, addresses.executor) || !tx.data) return [];
  const decoded = decodeFunctionData({ abi: tradeExecutorAbi, data: tx.data });
  if (decoded.functionName === "batchValueExecute") return decoded.args[0].map((call) => ({ ...call }));
  if (decoded.functionName === "batchExecute") return decoded.args[0].map((call) => ({ ...call, value: 0n }));
  return [];
}

export const isBatch = (tx: FlowTx) => batchCalls(tx).length > 0;
export const isDeposit = (tx: FlowTx) => isAddressEqual(tx.to, addresses.collateral);
export const isCreditsTransfer = (tx: FlowTx) => isAddressEqual(tx.to, addresses.credits);

const within = (address: Address, list: readonly Address[]) => list.some((each) => isAddressEqual(each, address));

const routerCall = (data: Hex) => {
  try {
    return decodeFunctionData({ abi: ROUTER, data });
  } catch {
    return undefined;
  }
};

/** The collateral a batch splits at a member's parent market, by market; a child's split names the collateral too. */
export function parentSplits(tx: FlowTx, members: readonly GroupMember[]): { market: Address; amount: bigint }[] {
  const parents = members.map((member) => member.ctx.parentMarket);
  return batchCalls(tx).flatMap((call) => {
    if (!isAddressEqual(call.to, addresses.router)) return [];
    const decoded = routerCall(call.data);
    if (decoded?.functionName !== "splitPosition") return [];
    const [token, market, amount] = decoded.args;
    return isAddressEqual(token, addresses.collateral) && within(market, parents) ? [{ market, amount }] : [];
  });
}

/** The credits a batch burns through the manager. */
export function creditsBurned(tx: FlowTx): bigint {
  return batchCalls(tx)
    .filter((call) => isAddressEqual(call.to, addresses.manager))
    .reduce((sum, call) => sum + decodeFunctionData({ abi: EXECUTE, data: call.data }).args[2], 0n);
}

const tokensOf = (member: GroupMember): Address[] =>
  member.sessionOptions.flatMap((each) => [each.underlying, each.upToken, each.downToken, each.invalidToken]);

const marketsOf = (member: GroupMember): Address[] => [
  member.ctx.parentMarket,
  ...member.sessionOptions.map((each) => each.childMarket),
];

function approvedToken(call: { to: Address; data: Hex }): Address[] {
  try {
    decodeFunctionData({ abi: APPROVE, data: call.data });
    return [call.to];
  } catch {
    return [];
  }
}

function swappedTokens(call: { data: Hex }): Address[] {
  try {
    const [params] = decodeFunctionData({ abi: ALGEBRA_ROUTER_ABI, data: call.data }).args;
    return [params.tokenIn, params.tokenOut];
  } catch {
    return [];
  }
}

/** The members a batch names, by the markets its router calls split or merge and the tokens it approves or swaps. */
export function sessionsOf(tx: FlowTx, members: readonly GroupMember[]): string[] {
  const named = new Set<string>();
  for (const call of batchCalls(tx)) {
    const decoded = isAddressEqual(call.to, addresses.router) ? routerCall(call.data) : undefined;
    const market = decoded ? (decoded.functionName === "splitFromBase" ? decoded.args[0] : decoded.args[1]) : undefined;
    const tokens = [...approvedToken(call), ...swappedTokens(call)];
    for (const member of members) {
      if (market && within(market, marketsOf(member))) named.add(member.sessionId);
      if (tokens.some((token) => within(token, tokensOf(member)))) named.add(member.sessionId);
    }
  }
  return [...named];
}

/** True when `tokens` holds any token of `options`. */
export const namesAny = (tokens: readonly Address[], options: readonly PredictOption[]) =>
  options.some((each) => tokens.some((token) => within(token, [each.underlying, each.upToken, each.downToken])));

/**
 * One deployed trade wallet on a chain where every send mines, unless `rejects` says the visitor turns it down. It keeps
 * the trade wallet's collateral (a deposit adds it, a parent split spends it), each option's underlying (its parent's
 * split adds it, its own split spends it) and the credits (a transfer moves them, the manager's `execute` burns them).
 */
export function groupChain(
  members: readonly GroupMember[],
  opts: {
    state?: (option: PredictOption) => OptionChainState;
    rejects?: (tx: FlowTx) => boolean;
    /** Sees each transaction the wallet is handed, after it is recorded. */
    onSend?: (tx: FlowTx) => void;
    collateral?: bigint;
    credits?: { owner: bigint; executor: bigint };
    blockGasLimit?: bigint;
  } = {},
) {
  const sent: FlowTx[] = [];
  const ledger: LandedTx[] = [];
  const balances = {
    collateral: opts.collateral ?? 0n,
    owner: opts.credits?.owner ?? 0n,
    executor: opts.credits?.executor ?? 0n,
  };
  const mined = new Set<Hash>();
  const receipt = (hash: Hash) =>
    ({ transactionHash: hash, status: "success", blockNumber: 19_000_000n, logs: [] }) as unknown as TransactionReceipt;

  /** Each option's underlying in the trade wallet, by lower-case child market: its parent's split in, its own split out. */
  const underlying = new Map<string, bigint>();
  const addUnderlying = (child: Address, amount: bigint) =>
    underlying.set(child.toLowerCase(), (underlying.get(child.toLowerCase()) ?? 0n) + amount);

  function moveUnderlying(tx: FlowTx) {
    for (const call of batchCalls(tx)) {
      const decoded = isAddressEqual(call.to, addresses.router) ? routerCall(call.data) : undefined;
      if (!decoded) continue;
      // xDAI split at the parent mints sDAI at the vault's rate first
      const [market, amount] =
        decoded.functionName === "splitFromBase"
          ? [decoded.args[0], (call.value * WAD) / VAULT_RATE]
          : [decoded.args[1], decoded.args[2]];
      const parentOf = members.find((member) => isAddressEqual(member.ctx.parentMarket, market));
      if (parentOf) {
        for (const each of parentOf.sessionOptions) addUnderlying(each.childMarket, amount);
        continue;
      }
      addUnderlying(market, decoded.functionName === "splitPosition" ? -amount : amount);
    }
  }

  function apply(tx: FlowTx) {
    let received = 0n;
    if (isDeposit(tx)) {
      const [, amount] = decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args;
      balances.collateral += amount;
      received = amount;
    } else if (isCreditsTransfer(tx)) {
      const [, amount] = decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args;
      balances.owner -= amount;
      balances.executor += amount;
    } else {
      balances.collateral -= parentSplits(tx, members).reduce((sum, split) => sum + split.amount, 0n);
      balances.executor -= creditsBurned(tx);
      moveUnderlying(tx);
    }
    ledger.push(landedTx(tx, received));
  }

  const gateway: TxGateway = {
    sendTransaction: (tx) => {
      if (opts.rejects?.(tx)) return Promise.reject(new UserRejectedRequestError(new Error("rejected")));
      sent.push(tx);
      const hash = `0x${sent.length.toString(16).padStart(64, "0")}` as Hash;
      mined.add(hash);
      apply(tx);
      opts.onSend?.(tx);
      return Promise.resolve(hash);
    },
    waitForReceipt: ({ hash }) => Promise.resolve(receipt(hash)),
    getReceipt: (hash) => Promise.resolve(mined.has(hash) ? receipt(hash) : null),
    isKnown: (hash) => Promise.resolve(mined.has(hash)),
  };

  const base = fakeReader({
    deployed: true,
    state: opts.state,
    landed: () => ledger,
    credits: (holder) => (holder === addresses.executor ? balances.executor : balances.owner),
    blockGasLimit: opts.blockGasLimit,
  });
  const reader = {
    ...base,
    collateralBalance: () => Promise.resolve(balances.collateral),
    optionStates: async (args: Parameters<typeof base.optionStates>[0]) =>
      (await base.optionStates(args)).map((state, index) => ({
        ...state,
        underlying: state.underlying + (underlying.get(args.options[index]!.childMarket.toLowerCase()) ?? 0n),
      })),
  };

  return { gateway, reader, sent, balances };
}

import type { FlowTx } from "@foresight/tx-orchestrator";
import {
  decodeFunctionData,
  erc20Abi,
  getAddress,
  isAddressEqual,
  toFunctionSelector,
  type Address,
  type Hex,
} from "viem";

import { executorAddress, type ExecutorCall } from "@/lib/trade-executor/executor";

import { gnosisRouterAbi, sDaiAddress, tradeExecutorAbi, tradeExecutorFactoryAddress } from "@/config/contracts";

import type { ChildResolution, ParentResolution, SessionResolution } from "../../../api/getSessionResolution";
import { conditionalRouterAbi } from "../../abi";
import type { GroupRedeemMember } from "../../groupPlan";
import { planTradeWalletRedeem, type RedeemPlan } from "../../plan";

/** Group members on gnosis, each with its own markets and tokens unless it names another member's. */

export const CHAIN_ID = 100;
export const SDAI = sDaiAddress(CHAIN_ID)!;
export const WAD = 10n ** 18n;

const at = (prefix: string): Address => getAddress(`0x${prefix.padEnd(40, "0")}`);
const same = (a: Address, b: Address) => isAddressEqual(a, b);

export const OWNER = at("1a01");
export const tradeWalletOf = (owner: Address) => executorAddress(tradeExecutorFactoryAddress(CHAIN_ID)!, owner);

/** Fixed-width prefixes, so no two keys, options or slots pad to one address; keys and indexes are 0 to 9. */
export const parentMarketOf = (key: number) => at(`ba${key}`);
export const parentTokenOf = (key: number, index: number) => at(`ea${key}${index}`);
export const childMarketOf = (key: number, option: number) => at(`ca${key}${option}`);
export const childTokenOf = (key: number, option: number, slot: number) => at(`da${key}${option}${slot}`);

export const DOWN = 0;
export const UP = 1;
export const INVALID = 2;

export type ChildState = { value: bigint } | "invalid" | "unresolved" | "undeployed";

export interface MemberSpec {
  /** Names the member's session and, unless shared, its addresses. */
  key: number;
  /** Whose parent market and parent tokens this member uses; its own by default. */
  parentKey?: number;
  /** Whose child markets and child tokens this member uses; its own by default. */
  childKey?: number;
  optionCount: number;
  parent: ParentResolution;
  children: Partial<Record<number, ChildState>>;
  /** Options then INVALID. */
  parentBalances: bigint[];
  /** [DOWN, UP, INVALID] per option. */
  childBalances: Partial<Record<number, bigint[]>>;
}

export const OPEN: ParentResolution = { resolved: false };

export function resolvedParent(numerators: bigint[]): ParentResolution {
  const options = numerators.length - 1;
  return {
    resolved: true,
    invalid: numerators[options] !== 0n,
    winningOutcomes: numerators.slice(0, options).flatMap((each, index) => (each === 0n ? [] : [index])),
    payoutNumerators: numerators,
    payoutDenominator: numerators.reduce((sum, each) => sum + each, 0n),
  };
}

function childResolution(market: Address, state: ChildState): ChildResolution {
  if (state === "undeployed") return { deployed: false };
  if (state === "unresolved") return { deployed: true, market, resolved: false };
  if (state === "invalid") {
    return {
      deployed: true,
      market,
      resolved: true,
      invalid: true,
      finalValue: null,
      payoutNumerators: [0n, 0n, 1n],
      payoutDenominator: 1n,
    };
  }
  return {
    deployed: true,
    market,
    resolved: true,
    invalid: false,
    finalValue: Number(state.value),
    payoutNumerators: [100n * WAD - state.value * WAD, state.value * WAD, 0n],
    payoutDenominator: 100n * WAD,
  };
}

export const sessionIdOf = (key: number) => `${20 + key}`;

export function member(spec: MemberSpec): GroupRedeemMember {
  const parentKey = spec.parentKey ?? spec.key;
  const childKey = spec.childKey ?? spec.key;
  const resolution: SessionResolution = {
    parent: spec.parent,
    children: Object.fromEntries(
      Array.from({ length: spec.optionCount }, (_, option) => [
        option,
        childResolution(childMarketOf(childKey, option), spec.children[option] ?? "undeployed"),
      ]),
    ),
  };
  return {
    sessionId: sessionIdOf(spec.key),
    collateral: SDAI,
    parentMarket: parentMarketOf(parentKey),
    resolution,
    parentTokens: Array.from({ length: spec.optionCount + 1 }, (_, index) => ({
      token: parentTokenOf(parentKey, index),
      balance: spec.parentBalances[index] ?? 0n,
    })),
    childTokens: Object.fromEntries(
      Array.from({ length: spec.optionCount }, (_, option) => [
        option,
        [DOWN, UP, INVALID].map((slot) => ({
          token: childTokenOf(childKey, option, slot),
          balance: spec.childBalances[option]?.[slot] ?? 0n,
        })),
      ]),
    ),
  };
}

/** Three options, 0 and 1 won, children valued 42, 73 and 10, holdings in every token. */
export function twoWinners(key: number): MemberSpec {
  return {
    key,
    optionCount: 3,
    parent: resolvedParent([1n, 1n, 0n, 0n]),
    children: { 0: { value: 42n }, 1: { value: 73n }, 2: { value: 10n } },
    parentBalances: [5n * WAD + 1n, 6n * WAD - 3n, 7n * WAD, 9n * WAD],
    childBalances: {
      0: [4n * WAD - 1_234_567_891n, 4n * WAD, 4n * WAD],
      1: [3n * WAD, 3n * WAD - 987_654_321n, 3n * WAD],
      2: [2n * WAD, 2n * WAD, 2n * WAD],
    },
  };
}

/** `twoWinners` with its parent still open. */
export const openSession = (key: number): MemberSpec => ({ ...twoWinners(key), parent: OPEN });

/** The member planned on its own, by the single-session planner. */
export const standalone = (each: GroupRedeemMember, owner: Address = OWNER): RedeemPlan => {
  const { sessionId: _sessionId, ...rest } = each;
  return planTradeWalletRedeem({ ...rest, chainId: CHAIN_ID, owner });
};

/** The inner calls of a trade wallet batch; none for no transaction. */
export function innerCalls(tx: FlowTx | null): ExecutorCall[] {
  if (!tx) return [];
  const outer = decodeFunctionData({ abi: tradeExecutorAbi, data: tx.data! });
  if (outer.functionName !== "batchExecute") throw new Error(`not a batchExecute: ${outer.functionName}`);
  return outer.args[0].map(({ to, data }: { to: Address; data: Hex }) => ({ to, data }));
}

const APPROVE = "0x095ea7b3";
const REDEEM_POSITIONS = toFunctionSelector("function redeemPositions(address,address,uint256[],uint256[])");

type Decoded =
  | { kind: "approve"; token: Address; amount: bigint }
  | { kind: "redeem"; market: Address; indexes: readonly bigint[]; amounts: readonly bigint[] };

function decode(call: ExecutorCall): Decoded {
  if (call.data.slice(0, 10).toLowerCase() === APPROVE) {
    const [, amount] = decodeFunctionData({ abi: erc20Abi, data: call.data }).args as readonly [Address, bigint];
    return { kind: "approve", token: call.to, amount };
  }
  if (call.data.slice(0, 10).toLowerCase() === REDEEM_POSITIONS) {
    const decoded = decodeFunctionData({ abi: gnosisRouterAbi, data: call.data });
    if (decoded.functionName !== "redeemPositions") throw new Error(`unexpected call ${decoded.functionName}`);
    const [, market, indexes, amounts] = decoded.args as readonly [Address, Address, bigint[], bigint[]];
    return { kind: "redeem", market, indexes, amounts };
  }
  const decoded = decodeFunctionData({ abi: conditionalRouterAbi, data: call.data });
  if (decoded.functionName !== "redeemConditionalToCollateral") {
    throw new Error(`unexpected call ${decoded.functionName} on ${call.to}`);
  }
  const [, market, indexes, , amounts] = decoded.args as readonly [Address, Address, bigint[], bigint[], bigint[]];
  return { kind: "redeem", market, indexes, amounts };
}

const marketsOf = (each: GroupRedeemMember): Address[] => [
  each.parentMarket,
  ...Object.values(each.resolution.children).flatMap((child) => (child?.deployed ? [child.market] : [])),
];

const tokensOf = (each: GroupRedeemMember): Address[] => [
  ...each.parentTokens.map(({ token }) => token),
  ...Object.values(each.childTokens).flatMap((holdings) => (holdings ?? []).map(({ token }) => token)),
];

/** Whether the call approves one of the member's tokens or redeems on one of its markets. */
export function touches(call: ExecutorCall, each: GroupRedeemMember): boolean {
  const decoded = decode(call);
  if (decoded.kind === "approve") return tokensOf(each).some((token) => same(token, decoded.token));
  return marketsOf(each).some((market) => same(market, decoded.market));
}

/** The token a redeem index pulls on a market, from the members' own tables. */
function tokenAt(members: readonly GroupRedeemMember[], market: Address, index: bigint): Address {
  for (const each of members) {
    if (same(each.parentMarket, market)) return each.parentTokens[Number(index)]!.token;
    for (const [option, child] of Object.entries(each.resolution.children)) {
      if (child?.deployed && same(child.market, market)) return each.childTokens[Number(option)]![Number(index)]!.token;
    }
  }
  throw new Error(`no member market ${market}`);
}

export interface TokenUse {
  token: Address;
  balance: bigint;
  approved: bigint;
  redeemed: bigint;
}

/** Per token contract across the batch: its balance, and the amounts approved and redeemed. */
export function tokenUse(members: readonly GroupRedeemMember[], calls: readonly ExecutorCall[]): TokenUse[] {
  const uses = new Map<string, TokenUse>();
  for (const each of members) {
    const holdings = [...each.parentTokens, ...Object.values(each.childTokens).flatMap((rows) => rows ?? [])];
    for (const { token, balance } of holdings) {
      uses.set(token.toLowerCase(), { token, balance, approved: 0n, redeemed: 0n });
    }
  }
  const entryFor = (token: Address) => {
    const use = uses.get(token.toLowerCase());
    if (!use) throw new Error(`the batch names ${token}, a token of no member`);
    return use;
  };
  for (const call of calls) {
    const decoded = decode(call);
    if (decoded.kind === "approve") {
      entryFor(decoded.token).approved += decoded.amount;
      continue;
    }
    decoded.indexes.forEach((index, position) => {
      entryFor(tokenAt(members, decoded.market, index)).redeemed += decoded.amounts[position] ?? 0n;
    });
  }
  return [...uses.values()];
}

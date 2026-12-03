import { getAddress } from "viem";

import { ctx, option } from "./fakes";
import { CREDITS_SLIPPAGE_BPS, SLIPPAGE_BPS } from "../../../oracle/tolerances";
import type { GroupFunding, GroupMember, GroupRequest } from "../../group";
import type { PredictOption } from "../../types";

/** A parent market address whose last byte is `slot`. */
export const parentOf = (slot: number) =>
  getAddress(`0x00000000000000000000000000000000000000${slot.toString(16).padStart(2, "0")}`);

export const tokensOf = ({ childMarket, underlying, upToken, downToken, invalidToken }: PredictOption) => ({
  childMarket,
  underlying,
  upToken,
  downToken,
  invalidToken,
});

/** A session of the group with its own parent, whose options are numbered from `first`, so no two members share a token. */
export function member(sessionId: string, slot: number, first: number, moved: number): GroupMember {
  const options = Array.from({ length: moved }, (_, index) => option(first + index));
  return {
    sessionId,
    ctx: ctx({ parentMarket: parentOf(slot) }),
    options,
    sessionOptions: Array.from({ length: moved + 2 }, (_, index) => tokensOf(option(first + index))),
  };
}

/** One member per count, `session-<n>`, with parents 0xa0, 0xa1, ... and options from 1, 31, 61, ... */
export const members = (moved: readonly number[]): GroupMember[] =>
  moved.map((count, index) => member(`session-${index}`, 0xa0 + index, 1 + index * 30, count));

export const groupRequest = (funding: GroupFunding, shares: readonly bigint[]): GroupRequest => ({
  ...funding,
  shares,
  slippage: { tradeBps: SLIPPAGE_BPS, creditsBps: CREDITS_SLIPPAGE_BPS },
  startedAt: 1_700_000_000,
});

/** Funding paid wholly by a collateral deposit of `collateralIn`. */
export const cash = (collateralIn: bigint): GroupFunding => ({
  deposit: collateralIn,
  depositNative: false,
  collateralIn,
  collateralBefore: 0n,
  creditsFromEoa: 0n,
  creditsToSpend: 0n,
});

export const sum = (values: readonly bigint[]) => values.reduce((total, each) => total + each, 0n);

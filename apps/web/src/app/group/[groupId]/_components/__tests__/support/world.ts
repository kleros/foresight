import type { Address } from "viem";

import type { LiquiditySession, ParentPrice, PoolState, SessionPools } from "@/features/liquidity/types";
import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import type { SessionLedger } from "@/features/sessions/api/getSessionLedger";
import type { SessionChartData, SessionDetail, SessionStats } from "@/features/sessions/types";

import type { ParentResolution } from "@/types/sessionResolution";

/** What each mocked read answers, per member; a test sets what it asserts on. */
export interface MemberWorld {
  detail: SessionDetail;
  sessionRead?: "loading" | "failed";
  stats?: SessionStats | "failed";
  /** The connected visitor's ledger in the member; an empty one where unset. */
  ledger?: SessionLedger | "loading" | "failed";
  parent?: ParentResolution;
  pools?: "live" | "empty" | "failed";
  /** By parent outcome index; null where the outcome has no priced pool. */
  prices?: (ParentPrice | null)[];
  pricesFailed?: boolean;
  chart?: SessionChartData;
}

export const world: { group: SessionGroup | null | "failed"; members: MemberWorld[] } = { group: null, members: [] };

export const memberOf = (parentMarket: string) =>
  world.members.find((member) => member.detail.parentMarket.toLowerCase() === parentMarket.toLowerCase());

const WAD = 10n ** 18n;

const address = (session: string, slot: number) =>
  `0x${session.padStart(8, "0")}${slot.toString(16).padStart(32, "0")}` as Address;

const LIVE: PoolState = { status: "live", sqrtPriceX96: 2n ** 96n, liquidity: WAD, tickSpacing: 60 };
const EMPTY: PoolState = { status: "empty", sqrtPriceX96: 2n ** 96n, tickSpacing: 60 };

export function poolsOf(member: MemberWorld): SessionPools {
  const session: LiquiditySession = {
    chainId: 100,
    parentMarket: member.detail.parentMarket,
    collateral: address("aaaa", 0),
    parentInvalid: address(member.detail.id, 998),
    branches: member.detail.options.map((option) => ({
      childMarket: option.market,
      outcome: option.underlyingToken!,
      upToken: option.upToken!,
      downToken: option.downToken!,
      invalidToken: option.invalidToken!,
    })),
  };
  const state = member.pools === "empty" ? EMPTY : LIVE;
  return { session, branches: member.detail.options.map(() => ({ up: state, down: state })) };
}

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import type { Address } from "viem";

import type { ParentPrice } from "@/features/liquidity/types";
import type { SessionLedger } from "@/features/sessions/api/getSessionLedger";
import type { SessionChartData, SessionDetail, SessionOption, SessionStats } from "@/features/sessions/types";
import { groupOption, groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { makeQueryClient } from "@/lib/query";

import { GroupPage } from "../../GroupPage";

export const WAD = 10n ** 18n;
const HOUR = 3600;
export const NOW = Math.floor(Date.now() / 1000);

const address = (session: string, slot: number) =>
  `0x${session.padStart(8, "0")}${slot.toString(16).padStart(32, "0")}` as Address;

/** A set-up member with `outcomeCount` events, opened a day ago and closing in a day, unless overridden. */
export function memberDetail(
  id: string,
  outcomeCount: number,
  overrides: Partial<SessionDetail> = {},
  options: SessionOption[] = groupSession(id, outcomeCount).options,
): SessionDetail {
  return {
    ...groupSession(id, outcomeCount, { options }),
    parentMarket: address(id, 0),
    deployer: address("ffff", 0),
    description: null,
    iconUri: null,
    heroUri: null,
    question: `Which events of session ${id}?`,
    itemName: "Event",
    itemNamePlural: "Events",
    metadataResolved: true,
    deployedChildCount: outcomeCount,
    setupComplete: true,
    openedAt: new Date((NOW - 24 * HOUR) * 1000),
    closesAt: new Date((NOW + 24 * HOUR) * 1000),
    collateralToken: address("aaaa", 0),
    collateralDecimals: 18,
    collateralSymbol: "sDAI",
    invalidToken: address(id, 999),
    blocks: [],
    ...overrides,
  };
}

/** Options out of index order, so an event's array position is not its outcome index. */
export const shuffledOptions = (id: string, order: number[]): SessionOption[] =>
  order.map((outcomeIndex) => groupOption(id, outcomeIndex));

export const stats = (volume: bigint, notional = 0n): SessionStats => ({
  traders: 1,
  volumeUnderlying: volume,
  volumeOutcome: notional,
  pools: [],
});

/**
 * A visitor's ledger in one member: `cost` underlying wei over all its events, and `positions` of its first event's
 * parent token, so its P&L is positions − cost.
 */
export function holding(detail: SessionDetail, cost: bigint, positions: bigint): SessionLedger {
  const count = BigInt(detail.outcomeCount);
  if (cost % count !== 0n) throw new Error("cost must split evenly over the member's events");
  return { splitCost: cost / count, balances: { [detail.options[0]!.underlyingToken!.toLowerCase()]: positions } };
}

export const price = (value: number, liquidity = WAD): ParentPrice => ({
  priceWad: BigInt(Math.round(value * 1e9)) * 10n ** 9n,
  liquidity,
});

export function chartOf(detail: SessionDetail): SessionChartData {
  const option = detail.options[0]!;
  const opened = Math.floor(detail.openedAt.getTime() / 1000);
  return [
    {
      option: {
        market: option.market,
        name: option.name,
        color: option.color,
        unit: option.unit,
        lowerBound: option.lowerBound,
        upperBound: option.upperBound,
      },
      points: [
        { timestamp: opened, value: 50 },
        { timestamp: opened + HOUR, value: 60 },
      ],
    },
  ];
}

export function renderGroup(groupId = "0xffff-devcon-8") {
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <GroupPage groupId={groupId} />
    </QueryClientProvider>,
  );
}

/** A member's block of events, found by its session's name. */
export const block = (name: string) => screen.getByRole("group", { name });

/** The block's event rows, in the order shown. */
export const rowsIn = (name: string) => within(block(name)).getAllByRole("listitem");

import type { SessionsQuery } from "@/lib/graphql/generated/graphql";

import { paths } from "@/config/paths";

import type { SessionSummary } from "../types";
import { toSessionSummary, type SessionRow } from "./toSessionSummary";

/** A group with every member the indexer links to it, whichever of them the listing's filters matched. */
export type ListedGroup = SessionsQuery["SessionGroup"][number];

/**
 * One card per ungrouped session, and one per group in the place of its first member on the page. A group card
 * counts and reads every member of the group, not only the members the filters matched.
 */
export function toListingCards(rows: SessionRow[], groups: readonly ListedGroup[], gateway: string): SessionSummary[] {
  const groupOf = new Map(groups.map((group) => [group.id, group]));
  const shown = new Set<string>();

  return rows.flatMap((row): SessionSummary[] => {
    const group = row.group_id ? groupOf.get(row.group_id) : undefined;
    if (!group) return [toSessionSummary(row, gateway)];
    if (shown.has(group.id)) return [];
    shown.add(group.id);

    const closes = group.sessions.flatMap(({ openingTime }) => (openingTime ? [Number(openingTime)] : []));
    return [
      {
        ...toSessionSummary(row, gateway),
        id: `group:${group.id}`,
        name: group.title,
        description: null,
        closesAt: closes.length > 0 ? new Date(Math.max(...closes) * 1000) : null,
        branchCount: group.sessions.reduce((sum, member) => sum + Number(member.outcomeCount), 0),
        href: paths.group.getHref(group.id),
        memberIds: group.sessions.map((member) => member.id),
      },
    ];
  });
}

/**
 * Cards in the whole listing: each listed market one card, less the extra markets of each group, which share one.
 * @param groups the groups holding a listed market, each with every member the indexer links to it.
 */
export function listingTotal(listed: readonly string[], groups: readonly ListedGroup[]): number {
  const inListing = new Set(listed.map((market) => market.toLowerCase()));
  const shared = groups.reduce((sum, group) => {
    const members = group.sessions.filter((member) => inListing.has(member.parentMarket.toLowerCase())).length;
    return sum + Math.max(0, members - 1);
  }, 0);
  return inListing.size - shared;
}

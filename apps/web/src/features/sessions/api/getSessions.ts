"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";

import { IPFS_GATEWAY } from "@/config/ipfs";

import { SESSION_GROUPS } from "./sessionGroupsQuery";
import { LISTED_PARENT_MARKETS, legacyAppHref, legacySessions } from "../utils/curatedListing";
import { listingWindow, toGroupSummary } from "../utils/groupListing";
import { ANY_POOL_LIQUID, boundarySeconds, sessionWhere, type SessionFilters } from "../utils/listing";
import { toSessionSummary } from "../utils/toSessionSummary";

const SESSIONS = graphql(`
  query Sessions($limit: Int!, $offset: Int!, $where: Session_bool_exp!) {
    SessionCounter {
      count
    }
    Session(
      where: { _and: [$where, { group_id: { _is_null: true } }] }
      order_by: { openedAt: desc }
      limit: $limit
      offset: $offset
    ) {
      id
      parentMarket
      deployer
      marketName
      title
      description
      icon
      heroImage
      itemNamePlural
      outcomeCount
      keyword
      openingTime
    }
  }
`);

const LIQUID_SESSIONS = graphql(`
  query LiquidSessions($where: Session_bool_exp!) {
    Session(where: $where) {
      id
    }
  }
`);

/** Which of these sessions have a pool holding liquidity, by the rule the status filter uses. */
async function liquidIds(sessionIds: string[]) {
  const { Session } = await fetchGraphql(LIQUID_SESSIONS, { where: { ...ANY_POOL_LIQUID, id: { _in: sessionIds } } });
  return new Set(Session.map((session) => session.id));
}

/** How often, in ms, the listing is read again, so a card's badge follows its pools' liquidity. */
const REREAD_MS = 30_000;

/** A group lists as one card, before the ungrouped sessions, matching the filters where any of its members does. */
export function useSessions({ page, filters }: { page: number; filters: SessionFilters }) {
  const boundary = boundarySeconds(Date.now());
  const where = { ...sessionWhere(filters, boundary), parentMarket: { _in: LISTED_PARENT_MARKETS } };

  return useQuery({
    queryKey: ["sessions", page, where],
    queryFn: async () => {
      const groups = (await fetchGraphql(SESSION_GROUPS, { where })).SessionGroup;
      const window = listingWindow(page, groups.length);
      const result = await fetchGraphql(SESSIONS, {
        limit: window.sessionLimit + 1,
        offset: window.sessionOffset,
        where,
      });

      const grouped = new Set(groups.flatMap((group) => group.sessions.map((session) => session.id)));
      const rows = result.Session.filter((row) => !grouped.has(row.id));
      const hasNextPage = groups.length > window.groupEnd || rows.length > window.sessionLimit;
      const legacy = legacySessions(filters, boundary);
      const pageGroups = groups.slice(window.groupStart, window.groupEnd);
      const pageRows = rows.slice(0, window.sessionLimit);
      const liquid = await liquidIds([
        ...pageGroups.flatMap((group) => group.sessions.map((session) => session.id)),
        ...pageRows.map((row) => row.id),
      ]).catch(() => undefined);
      const sessions = [
        ...pageGroups.flatMap((group) => {
          const summary = toGroupSummary(group, IPFS_GATEWAY);
          if (!summary) return [];
          const members = summary.members?.map((member) => ({ ...member, hasLiquidity: liquid?.has(member.id) }));
          return [{ ...summary, members }];
        }),
        ...pageRows.map((row) => ({
          ...toSessionSummary(row, IPFS_GATEWAY),
          href: legacyAppHref(row.parentMarket),
          hasLiquidity: liquid?.has(row.id),
        })),
      ];
      const groupedListed = groups
        .flatMap((group) => group.sessions)
        .filter((session) => LISTED_PARENT_MARKETS.includes(session.parentMarket as Address)).length;

      return {
        sessions: hasNextPage ? sessions : [...sessions, ...legacy],
        hasNextPage,
        total: LISTED_PARENT_MARKETS.length - groupedListed + groups.length + legacy.length,
      };
    },
    placeholderData: keepPreviousData,
    refetchInterval: REREAD_MS,
  });
}

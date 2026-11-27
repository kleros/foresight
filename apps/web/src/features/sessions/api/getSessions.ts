"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";

import { IPFS_GATEWAY } from "@/config/ipfs";

import { LISTED_PARENT_MARKETS, legacySessions } from "../utils/curatedListing";
import { boundarySeconds, PER_PAGE, sessionWhere, type SessionFilters } from "../utils/listing";
import { toListingCards, type GroupMemberRow } from "../utils/toSessionSummary";

const SESSIONS = graphql(`
  query Sessions($limit: Int!, $offset: Int!, $where: Session_bool_exp!) {
    SessionCounter {
      count
    }
    Session(where: $where, order_by: { openedAt: desc }, limit: $limit, offset: $offset) {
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
      group {
        id
        title
      }
    }
  }
`);

const GROUP_LISTING = graphql(`
  query SessionGroupListing($ids: [String!]!) {
    SessionGroup(where: { id: { _in: $ids } }) {
      id
      sessions(order_by: { groupIndex: asc }) {
        id
        outcomeCount
        keyword
        openingTime
      }
    }
  }
`);

/** Every member the indexer holds of each group, whether or not it matched the listing's filters. */
async function fetchGroupMembers(ids: string[]): Promise<Map<string, GroupMemberRow[]>> {
  if (ids.length === 0) return new Map();
  const { SessionGroup } = await fetchGraphql(GROUP_LISTING, { ids });
  return new Map(SessionGroup.map((group) => [group.id, group.sessions]));
}

export function useSessions({ page, filters }: { page: number; filters: SessionFilters }) {
  const boundary = boundarySeconds(Date.now());
  const where = { ...sessionWhere(filters, boundary), parentMarket: { _in: LISTED_PARENT_MARKETS } };

  return useQuery({
    queryKey: ["sessions", page, where],
    queryFn: async () => {
      const result = await fetchGraphql(SESSIONS, {
        limit: PER_PAGE + 1,
        offset: (page - 1) * PER_PAGE,
        where,
      });

      const rows = result.Session;
      const hasNextPage = rows.length > PER_PAGE;
      const legacy = legacySessions(filters, boundary);
      const listed = rows.slice(0, PER_PAGE);
      const groupIds = [...new Set(listed.flatMap((row) => (row.group ? [row.group.id] : [])))];
      const sessions = toListingCards(listed, IPFS_GATEWAY, await fetchGroupMembers(groupIds));

      return {
        sessions: hasNextPage ? sessions : [...sessions, ...legacy],
        hasNextPage,
        // group members on this page count as their one card
        total: LISTED_PARENT_MARKETS.length - (listed.length - sessions.length) + legacy.length,
      };
    },
    placeholderData: keepPreviousData,
  });
}

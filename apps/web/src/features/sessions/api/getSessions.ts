"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";

import { IPFS_GATEWAY } from "@/config/ipfs";

import { LISTED_PARENT_MARKETS, legacySessions } from "../utils/curatedListing";
import { listingWindow, toGroupSummary } from "../utils/groupListing";
import { boundarySeconds, sessionWhere, type SessionFilters } from "../utils/listing";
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

const SESSION_GROUPS = graphql(`
  query SessionGroups($where: Session_bool_exp!) {
    SessionGroup(where: { sessions: $where }, order_by: { id: asc }) {
      id
      title
      sessions(order_by: [{ groupIndex: asc }, { id: asc }]) {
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
  }
`);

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
      const sessions = [
        ...groups
          .slice(window.groupStart, window.groupEnd)
          .flatMap((group) => toGroupSummary(group, IPFS_GATEWAY) ?? []),
        ...rows.slice(0, window.sessionLimit).map((row) => toSessionSummary(row, IPFS_GATEWAY)),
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
  });
}

"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";
import { STALE_TIME } from "@/lib/query";

const SESSION_GROUP = graphql(`
  query SessionGroupPage($groupId: String!) {
    SessionGroup(where: { id: { _eq: $groupId } }, limit: 1) {
      id
      title
      sessions(order_by: [{ groupIndex: asc }, { id: asc }]) {
        id
        parentMarket
        title
        marketName
        outcomeCount
      }
    }
  }
`);

export interface SessionGroupMember {
  sessionId: string;
  parentMarket: Address;
  /** Metadata title, or the market name where metadata did not resolve. */
  name: string;
  outcomeCount: number;
}

export interface SessionGroup {
  id: string;
  title: string;
  /** Every session the indexer links to the group, in the group's order. */
  members: SessionGroupMember[];
}

export const sessionGroupKey = (groupId: string) => ["session-group", groupId] as const;

/** Null where the indexer holds no group with this id. */
export function useSessionGroup(groupId: string) {
  return useQuery({
    queryKey: sessionGroupKey(groupId),
    queryFn: async (): Promise<SessionGroup | null> => {
      const group = (await fetchGraphql(SESSION_GROUP, { groupId })).SessionGroup[0];
      if (!group) return null;
      return {
        id: group.id,
        title: group.title,
        members: group.sessions.map((session) => ({
          sessionId: session.id,
          parentMarket: session.parentMarket as Address,
          name: session.title || session.marketName,
          outcomeCount: Number(session.outcomeCount),
        })),
      };
    },
    staleTime: STALE_TIME.structural,
  });
}

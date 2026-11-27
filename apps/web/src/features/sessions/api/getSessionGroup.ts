"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";
import { STALE_TIME } from "@/lib/query";

const SESSION_GROUP = graphql(`
  query SessionGroupMembers($groupId: String!) {
    SessionGroup(where: { id: { _eq: $groupId } }, limit: 1) {
      id
      title
      sessions(order_by: { groupIndex: asc }) {
        parentMarket
      }
    }
  }
`);

export interface SessionGroupMembers {
  id: string;
  title: string;
  /** The members the indexer found, in their group order. */
  parentMarkets: Address[];
}

/** Null where the indexer holds no group with this id. */
export function useSessionGroup(groupId: string) {
  return useQuery({
    queryKey: ["session-group", groupId],
    queryFn: async (): Promise<SessionGroupMembers | null> => {
      const group = (await fetchGraphql(SESSION_GROUP, { groupId })).SessionGroup[0];
      if (!group) return null;
      return {
        id: group.id,
        title: group.title,
        parentMarkets: group.sessions.map((session) => session.parentMarket as Address),
      };
    },
    staleTime: STALE_TIME.structural,
  });
}

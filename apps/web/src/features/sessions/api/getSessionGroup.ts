"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { graphql } from "@/lib/graphql/generated";
import { STALE_TIME } from "@/lib/query";

const SESSION_GROUP = graphql(`
  query SessionGroupMembers($id: String!) {
    SessionGroup(where: { id: { _eq: $id } }, limit: 1) {
      id
      title
      sessions(order_by: [{ groupIndex: asc }, { id: asc }]) {
        id
        parentMarket
      }
    }
  }
`);

export interface SessionGroup {
  id: string;
  title: string;
  /** In the order the members claim; each read on its own session page by its parent market. */
  members: { id: string; parentMarket: Address }[];
}

export const sessionGroupKey = (groupId?: string) => ["session-group", groupId] as const;

/** The group and every session the indexer links to it; null where the indexer holds no such group. */
export async function fetchSessionGroup(groupId: string): Promise<SessionGroup | null> {
  const [row] = (await fetchGraphql(SESSION_GROUP, { id: groupId })).SessionGroup;
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    members: row.sessions.map((session) => ({ id: session.id, parentMarket: session.parentMarket as Address })),
  };
}

export function useSessionGroup(groupId: string | undefined) {
  return useQuery({
    queryKey: sessionGroupKey(groupId),
    queryFn: groupId ? () => fetchSessionGroup(groupId) : skipToken,
    staleTime: STALE_TIME.structural,
  });
}

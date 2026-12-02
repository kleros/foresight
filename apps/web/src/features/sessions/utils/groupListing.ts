import type { SessionGroupsQuery } from "@/lib/graphql/generated/graphql";

import { paths } from "@/config/paths";

import type { SessionSummary } from "../types";
import { PER_PAGE } from "./listing";
import { groupTitle } from "./sessionGroup";
import { toSessionSummary } from "./toSessionSummary";

export type GroupRow = SessionGroupsQuery["SessionGroup"][number];

/** A group card's id; never a factory session id, so the card reads no resolution of its own. */
export const groupCardId = (groupId: string) => `group:${groupId}`;

/** One card for the group, over every member the indexer links to it. */
export function toGroupSummary(group: GroupRow, gateway: string): SessionSummary | null {
  const members = group.sessions.map((row) => toSessionSummary(row, gateway));
  const [first] = members;
  if (!first) return null;
  const closing = members.flatMap((member) => (member.closesAt ? [member.closesAt.getTime()] : []));
  return {
    id: groupCardId(group.id),
    parentMarket: first.parentMarket,
    deployer: first.deployer,
    name:
      groupTitle(
        group.title,
        members.map((member) => ({ outcomeCount: member.branchCount, itemNamePlural: member.branchNoun })),
      ) ?? "",
    description: `${members.length} ${members.length === 1 ? "question" : "questions"} in one market`,
    iconUri: members.find((member) => member.iconUri)?.iconUri ?? null,
    heroUri: members.find((member) => member.heroUri)?.heroUri ?? null,
    closesAt: closing.length > 0 ? new Date(Math.max(...closing)) : null,
    branchCount: members.reduce((sum, member) => sum + member.branchCount, 0),
    branchNoun: first.branchNoun,
    keyword: [group.title, ...members.map((member) => member.keyword)].join(" ").toLowerCase(),
    href: paths.group.getHref(group.id),
    group: true,
    members: members.map(({ id, closesAt }) => ({ id, closesAt })),
  };
}

/**
 * Where one listing page falls when every group card comes before the ungrouped sessions: the groups it shows, and
 * the offset and count of sessions that fill the rest.
 */
export function listingWindow(page: number, groupCount: number) {
  const first = (page - 1) * PER_PAGE;
  const groupStart = Math.min(first, groupCount);
  const groupEnd = Math.min(first + PER_PAGE, groupCount);
  return {
    groupStart,
    groupEnd,
    sessionOffset: Math.max(0, first - groupCount),
    sessionLimit: PER_PAGE - (groupEnd - groupStart),
  };
}

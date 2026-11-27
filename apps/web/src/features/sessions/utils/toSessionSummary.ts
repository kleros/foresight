import type { SessionsQuery } from "@/lib/graphql/generated/graphql";

import { paths } from "@/config/paths";

import type { SessionSummary } from "../types";
import { toSessionCore } from "./toSessionCore";

export type SessionRow = SessionsQuery["Session"][number];

export function toSessionSummary(row: SessionRow, gateway: string): SessionSummary {
  return {
    ...toSessionCore(row, gateway),
    branchCount: Number(row.outcomeCount),
    branchNoun: row.itemNamePlural || "Branches",
    keyword: row.keyword,
  };
}

/** One card per ungrouped session, and one per group at its first listed member. */
export function toListingCards(rows: SessionRow[], gateway: string): SessionSummary[] {
  const groups = new Map<string, SessionRow[]>();
  for (const row of rows) if (row.group) groups.set(row.group.id, [...(groups.get(row.group.id) ?? []), row]);

  return rows.flatMap((row): SessionSummary[] => {
    if (!row.group) return [toSessionSummary(row, gateway)];
    const members = groups.get(row.group.id)!;
    if (members[0] !== row) return [];
    const first = toSessionSummary(row, gateway);
    const closes = members.flatMap(({ openingTime }) => (openingTime ? [Number(openingTime)] : []));
    return [
      {
        ...first,
        id: `group:${row.group.id}`,
        name: row.group.title,
        description: null,
        closesAt: closes.length > 0 ? new Date(Math.min(...closes) * 1000) : null,
        branchCount: members.reduce((sum, member) => sum + Number(member.outcomeCount), 0),
        keyword: [row.group.title.toLowerCase(), ...members.map((member) => member.keyword)].join(" "),
        href: paths.group.getHref(row.group.id),
        memberIds: members.map((member) => member.id),
      },
    ];
  });
}

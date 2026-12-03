import { Fragment } from "react";

import type { SessionDetail } from "@/features/sessions/types";

import { ExternalLink } from "@/components/ui/ExternalLink";

import { DEFAULT_CHAIN } from "@/config/chains";
import { seerMarketUrl } from "@/config/site";

/** The session page's Advanced line, with one Seer link per question. */
export function GroupAdvanced({
  members,
}: {
  members: readonly Pick<SessionDetail, "id" | "parentMarket" | "question">[];
}) {
  const links = members.flatMap((member) => {
    const url = seerMarketUrl(member.parentMarket, DEFAULT_CHAIN.id);
    return url ? [{ id: member.id, url, question: member.question }] : [];
  });
  if (links.length === 0) return null;

  return (
    <p className="type-label text-fs-text-secondary mt-2 mb-16">
      Advanced: trade or add liquidity for the outcome tokens on Seer
      {links.map((link) => (
        <Fragment key={link.id}>
          {" · "}
          <ExternalLink href={link.url}>{link.question}</ExternalLink>
        </Fragment>
      ))}
    </p>
  );
}

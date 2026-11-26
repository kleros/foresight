import type { SessionGroupRef, SessionMetadataDocument } from "@foresight/session-metadata";
import type { EvmOnEventContext, Session, SessionGroup } from "envio";

import { ipfsPath, keywordOf } from ".";
import { CURATED_GROUPS } from "./curatedGroups";
import { fetchSessionMetadata } from "./ipfs/fetchSessionMetadata";

type Seat = Pick<Session, "chainId" | "factory" | "collateralToken">;

/** Whether a session may sit in `group`; a session of unknown collateral sits in none. */
export const sameSeat = (group: Seat | undefined, session: Seat): boolean =>
  session.collateralToken !== undefined &&
  (group === undefined ||
    (group.chainId === session.chainId &&
      group.factory === session.factory &&
      group.collateralToken === session.collateralToken));

/** The curated table wins over the document, so a curated session is grouped whatever its metadata says. */
export const groupRefOf = (parentMarket: string, metadata: SessionMetadataDocument | null) =>
  CURATED_GROUPS[parentMarket.toLowerCase()] ?? metadata?.group;

/**
 * Links `session` to its group, creating the group from it when it is the first member.
 * @returns the session with its group fields set, for the caller to write.
 */
export async function joinGroup(context: EvmOnEventContext, session: Session, ref: SessionGroupRef): Promise<Session> {
  const id = `${session.deployer}-${ref.key}`;
  const group = await context.SessionGroup.get(id);

  if (!sameSeat(group, session)) {
    context.log.warn(`Session ${session.id} refused by group ${id}: its chain, factory or collateral does not match`);

    return { ...session, group_id: undefined, groupIndex: ref.index, groupStatus: "refused" };
  }

  const rivals = group
    ? (await context.Session.getWhere({ group_id: { _eq: id } })).filter(
        (member) => member.id !== session.id && member.groupIndex === ref.index,
      )
    : [];
  rivals.forEach((rival) => context.Session.set({ ...rival, groupStatus: "conflicting" }));

  const next: SessionGroup = group
    ? { ...group, found: group.found + 1 }
    : {
        id,
        deployer: session.deployer,
        key: ref.key,
        title: ref.title,
        count: ref.count,
        found: 1,
        chainId: session.chainId,
        factory: session.factory,
        collateralToken: session.collateralToken!,
      };
  context.SessionGroup.set(next);

  return { ...session, group_id: id, groupIndex: ref.index, groupStatus: rivals.length > 0 ? "conflicting" : "member" };
}

/** The Session fields read from its metadata document. */
export const metadataFields = (
  session: Pick<Session, "marketName" | "outcomes">,
  metadata: SessionMetadataDocument | null,
) => ({
  metadataResolved: metadata !== null,
  title: metadata?.session.title,
  description: metadata?.session.description,
  heroImage: metadata?.session.heroImage,
  icon: metadata?.session.icon,
  itemName: metadata?.session.itemName,
  itemNamePlural: metadata?.session.itemNamePlural,
  blocks: metadata?.session.blocks ?? [],
  keyword: keywordOf([
    session.marketName,
    ...session.outcomes,
    metadata?.session.title,
    metadata?.session.description,
    ...(metadata?.children.map((child) => child.displayName) ?? []),
  ]),
});

const RETRY_BASE_SECONDS = 600n;

/** Backoff doubles per attempt: 10 minutes after the deploy's fetch, then 20, 40 … */
export const retryAt = (timestamp: bigint, attempt: number): bigint =>
  timestamp + (RETRY_BASE_SECONDS << BigInt(attempt));

/** Refetches every unresolved session whose retry is due, and groups the ones that resolve. */
export async function retryPendingMetadata(context: EvmOnEventContext, timestamp: bigint): Promise<void> {
  const unresolved = await context.Session.getWhere({ metadataResolved: { _eq: false } });
  const due = unresolved.filter(
    (session) => session.metadataRetryAt !== undefined && session.metadataRetryAt <= timestamp,
  );

  // one at a time, since two sessions resolving into one group both update its count
  for (const session of due) {
    const attempt = session.metadataAttempts + 1;
    const metadata = await context.effect(fetchSessionMetadata, { path: ipfsPath(session.metadataUri), attempt });
    const retried: Session = {
      ...session,
      ...metadataFields(session, metadata),
      metadataAttempts: attempt,
      metadataRetryAt: metadata === null ? retryAt(timestamp, attempt) : undefined,
    };
    const ref = metadata?.group;
    if (metadata === null || retried.groupStatus !== "pending") context.Session.set(retried);
    else context.Session.set(ref ? await joinGroup(context, retried, ref) : { ...retried, groupStatus: undefined });
  }
}

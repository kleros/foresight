import type { SessionGroupRef, SessionMetadataDocument } from "@foresight/session-metadata";
import type { EvmOnEventContext, Session, SessionGroup } from "envio";

import { ipfsPath, keywordOf } from ".";
import { CURATED_GROUPS } from "./curatedGroups";
import { backfillGroupPredictions } from "./groupPrediction";
import { fetchSessionMetadata } from "./ipfs/fetchSessionMetadata";

type Seat = Pick<Session, "chainId" | "factory" | "collateralToken">;

/** Whether a session may sit in `group`; a session of unknown collateral sits in none. */
export const sameSeat = (group: Seat | undefined, session: Seat): boolean =>
  session.collateralToken !== undefined &&
  (group === undefined ||
    (group.chainId === session.chainId &&
      group.factory === session.factory &&
      group.collateralToken === session.collateralToken));

/** A group a session claims, and the id of that group's row. */
export type GroupClaim = { id: string; ref: SessionGroupRef };

/** The curated table wins over the document, so a curated session is grouped whatever its metadata says. */
export const groupClaimOf = (
  session: Pick<Session, "deployer" | "parentMarket">,
  metadata: SessionMetadataDocument | null,
): GroupClaim | undefined => {
  const ref = CURATED_GROUPS[session.parentMarket.toLowerCase()] ?? metadata?.group;

  return ref && { id: `${session.deployer}-${ref.key}`, ref };
};

/**
 * Links `session` to its group, creating the group from it when it is the first member, and joins the
 * session's earlier trades into the group's predictions.
 * @returns the session with its group fields set, for the caller to write.
 */
export async function joinGroup(
  context: EvmOnEventContext,
  session: Session,
  { id, ref }: GroupClaim,
): Promise<Session> {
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
  await backfillGroupPredictions(context, session.id, id);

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

const RETRY_BASE_BLOCKS = 600n;
const RETRY_CAP_BLOCKS = 4_800n;

/** Blocks between the block handler's sweeps for due retries. */
export const RETRY_SWEEP_BLOCKS = 600;

/** Backoff in blocks: 600 after the deploy's fetch, doubling per attempt up to 4800. */
export const retryAt = (block: bigint, attempt: number): bigint => {
  const wait = RETRY_BASE_BLOCKS << BigInt(attempt);

  return block + (wait < RETRY_CAP_BLOCKS ? wait : RETRY_CAP_BLOCKS);
};

/** Envio's test indexer never reports realtime, so tests set this to run retries during replay. */
const retriesDuringSync = () => process.env.ENVIO_METADATA_RETRY_DURING_SYNC === "true";

/**
 * Refetches every unresolved session whose retry is due at `block`, and groups the ones that resolve. Waits for
 * realtime: during a sync every refetch reaches the gateway minutes apart, and the first realtime sweep runs them all.
 */
export async function retryPendingMetadata(context: EvmOnEventContext, block: bigint): Promise<void> {
  if (!context.chain.isRealtime && !retriesDuringSync()) return;

  const unresolved = await context.Session.getWhere({ metadataResolved: { _eq: false } });
  const isDue = (session: Session) =>
    !session.metadataResolved && session.metadataRetryAt !== undefined && session.metadataRetryAt <= block;

  // one at a time, re-read each time, since resolving one session can mark another conflicting
  for (const { id } of unresolved.filter(isDue)) {
    const session = await context.Session.get(id);
    if (!session || !isDue(session)) continue;

    const attempt = session.metadataAttempts + 1;
    const metadata = await context.effect(fetchSessionMetadata, {
      path: ipfsPath(session.metadataUri),
      session: session.id,
      attempt,
    });
    const retried: Session = {
      ...session,
      ...metadataFields(session, metadata),
      metadataAttempts: attempt,
      metadataRetryAt: metadata === null ? retryAt(block, attempt) : undefined,
    };
    const claim = groupClaimOf(retried, metadata);
    if (metadata === null || retried.groupStatus !== "pending") context.Session.set(retried);
    else context.Session.set(claim ? await joinGroup(context, retried, claim) : { ...retried, groupStatus: undefined });
  }
}

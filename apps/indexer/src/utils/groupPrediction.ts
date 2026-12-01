import type { EvmOnEventContext, GroupPrediction } from "envio";

/** Seconds after the entry's first transaction a later one may come and still join: each batch is signed on its own. */
export const JOIN_SECONDS = 900n;

export interface PredictionTx {
  hash: string;
  blockNumber: bigint;
  timestamp: bigint;
  session: string;
}

type Held = Pick<GroupPrediction, "timestamp" | "sessions" | "transactionHashes">;

/** A transaction already joined holds every session it trades, so its other rows join too. */
export const joins = (entry: Held | undefined, tx: PredictionTx): boolean =>
  entry !== undefined &&
  (entry.transactionHashes.includes(tx.hash) ||
    (tx.timestamp - entry.timestamp <= JOIN_SECONDS && !entry.sessions.includes(tx.session)));

const cursorId = (group: string, executor: string) => `${group}-${executor}`;

/** The group prediction a new `Prediction` row of `executor` in a session of `group` belongs to, written as it joins. */
export async function joinGroupPrediction(
  context: EvmOnEventContext,
  group: string,
  executor: string,
  tx: PredictionTx,
): Promise<string> {
  const cursor = await context.GroupPredictionCursor.get(cursorId(group, executor));
  const current = cursor === undefined ? undefined : await context.GroupPrediction.get(cursor.current_id);

  if (current !== undefined && joins(current, tx)) {
    context.GroupPrediction.set({
      ...current,
      lastBlock: tx.blockNumber,
      sessions: current.sessions.includes(tx.session) ? current.sessions : [...current.sessions, tx.session],
      transactionHashes: current.transactionHashes.includes(tx.hash)
        ? current.transactionHashes
        : [...current.transactionHashes, tx.hash],
    });
    return current.id;
  }

  const id = `${group}-${executor}-${tx.hash}`;
  context.GroupPrediction.set({
    id,
    group_id: group,
    executor_id: executor,
    blockNumber: tx.blockNumber,
    lastBlock: tx.blockNumber,
    timestamp: tx.timestamp,
    sessions: [tx.session],
    transactionHashes: [tx.hash],
  });
  context.GroupPredictionCursor.set({ id: cursorId(group, executor), current_id: id });
  return id;
}

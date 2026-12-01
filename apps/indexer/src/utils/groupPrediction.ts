import type { EvmOnEventContext, GroupPrediction, Prediction } from "envio";

/** Seconds after the entry's first transaction a later one may come and still join: each batch is signed on its own. */
export const JOIN_SECONDS = 900n;

export interface PredictionTx {
  hash: string;
  blockNumber: bigint;
  timestamp: bigint;
  session: string;
}

type Held = Pick<GroupPrediction, "timestamp" | "transactionHashes">;

export const joins = (entry: Held | undefined, tx: PredictionTx): boolean =>
  entry !== undefined &&
  (entry.transactionHashes.includes(tx.hash) ||
    (tx.timestamp >= entry.timestamp && tx.timestamp - entry.timestamp <= JOIN_SECONDS));

const cursorId = (group: string, executor: string) => `${group}-${executor}`;

const joined = (entry: GroupPrediction, tx: PredictionTx): GroupPrediction => ({
  ...entry,
  lastBlock: tx.blockNumber > entry.lastBlock ? tx.blockNumber : entry.lastBlock,
  sessions: entry.sessions.includes(tx.session) ? entry.sessions : [...entry.sessions, tx.session],
  transactionHashes: entry.transactionHashes.includes(tx.hash)
    ? entry.transactionHashes
    : [...entry.transactionHashes, tx.hash],
});

const opened = (group: string, executor: string, tx: PredictionTx): GroupPrediction => ({
  id: `${group}-${executor}-${tx.hash}`,
  group_id: group,
  executor_id: executor,
  blockNumber: tx.blockNumber,
  lastBlock: tx.blockNumber,
  timestamp: tx.timestamp,
  sessions: [tx.session],
  transactionHashes: [tx.hash],
});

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
    context.GroupPrediction.set(joined(current, tx));
    return current.id;
  }

  const entry = opened(group, executor, tx);
  context.GroupPrediction.set(entry);
  context.GroupPredictionCursor.set({ id: cursorId(group, executor), current_id: entry.id });
  return entry.id;
}

const byTime = (a: Prediction, b: Prediction) =>
  a.timestamp === b.timestamp ? a.transactionHash.localeCompare(b.transactionHash) : a.timestamp < b.timestamp ? -1 : 1;

/**
 * Joins `session`'s `Prediction` rows that have no group prediction into `group`'s entries, oldest first.
 * A row joins the wallet's latest entry that starts at or before it; the cursor only moves to a later entry.
 */
export async function backfillGroupPredictions(
  context: EvmOnEventContext,
  session: string,
  group: string,
): Promise<void> {
  const markets = await context.ChildMarket.getWhere({ session_id: { _eq: session } });
  const rows = (
    await Promise.all(markets.map((market) => context.Prediction.getWhere({ childMarket_id: { _eq: market.id } })))
  )
    .flat()
    .filter((row) => row.groupPrediction_id === undefined)
    .sort(byTime);

  const entriesOf = new Map<string, GroupPrediction[]>();
  for (const row of rows) {
    const executor = row.executor_id;
    let entries = entriesOf.get(executor);
    if (entries === undefined) {
      entries = (await context.GroupPrediction.getWhere({ executor_id: { _eq: executor } })).filter(
        (entry) => entry.group_id === group,
      );
      entriesOf.set(executor, entries);
    }

    const tx = { hash: row.transactionHash, blockNumber: row.blockNumber, timestamp: row.timestamp, session };
    const covering =
      entries.find((entry) => entry.transactionHashes.includes(tx.hash)) ??
      entries
        .filter((entry) => entry.timestamp <= tx.timestamp)
        .reduce<GroupPrediction | undefined>(
          (latest, entry) => (latest && latest.timestamp > entry.timestamp ? latest : entry),
          undefined,
        );

    let entry: GroupPrediction;
    if (covering !== undefined && joins(covering, tx)) {
      entry = joined(covering, tx);
      entries.splice(entries.indexOf(covering), 1, entry);
    } else {
      entry = opened(group, executor, tx);
      if (entries.every((other) => other.timestamp <= entry.timestamp)) {
        context.GroupPredictionCursor.set({ id: cursorId(group, executor), current_id: entry.id });
      }
      entries.push(entry);
    }
    context.GroupPrediction.set(entry);
    context.Prediction.set({ ...row, groupPrediction_id: entry.id });
  }
}

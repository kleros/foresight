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

type Replayed = { row: Prediction; session: string };

/** The wallet's entries as the live join cuts them from `rows` in order, and each row's entry id. */
function cut(group: string, executor: string, rows: Replayed[]) {
  const entries: GroupPrediction[] = [];
  const entryOf = new Map<string, string>();
  let current: GroupPrediction | undefined;
  for (const { row, session } of rows) {
    const tx = { hash: row.transactionHash, blockNumber: row.blockNumber, timestamp: row.timestamp, session };
    if (current !== undefined && joins(current, tx)) {
      current = joined(current, tx);
      entries[entries.length - 1] = current;
    } else {
      current = opened(group, executor, tx);
      entries.push(current);
    }
    entryOf.set(row.id, current.id);
  }
  return { entries, entryOf };
}

const sameEntry = (a: GroupPrediction | undefined, b: GroupPrediction) =>
  a !== undefined &&
  a.lastBlock === b.lastBlock &&
  a.sessions.join() === b.sessions.join() &&
  a.transactionHashes.join() === b.transactionHashes.join();

/**
 * Joins `session`'s `Prediction` rows that have no group prediction into `group`, re-cutting each wallet's entries as
 * the live join would have cut them had the session been a member from the start.
 */
export async function backfillGroupPredictions(
  context: EvmOnEventContext,
  session: string,
  group: string,
): Promise<void> {
  const markets = await context.ChildMarket.getWhere({ session_id: { _eq: session } });
  const late = (
    await Promise.all(markets.map((market) => context.Prediction.getWhere({ childMarket_id: { _eq: market.id } })))
  )
    .flat()
    .filter((row) => row.groupPrediction_id === undefined);
  if (late.length === 0) return;

  const executors = [...new Set(late.map((row) => row.executor_id))];
  const held = (await context.GroupPrediction.getWhere({ executor_id: { _in: executors } })).filter(
    (entry) => entry.group_id === group,
  );
  const members =
    held.length === 0 ? [] : await context.Prediction.getWhere({ groupPrediction_id: { _in: held.map((e) => e.id) } });
  const sessionOf = new Map(
    (await Promise.all([...new Set(members.map((row) => row.childMarket_id))].map((id) => context.ChildMarket.get(id))))
      .filter((market) => market !== undefined)
      .map((market) => [market.id, market.session_id]),
  );

  // Prediction has no log index: a transaction's place among same-block ones follows the entries already cut.
  const heldOrder = new Map(
    held
      .slice()
      .sort((a, b) => Number(a.timestamp - b.timestamp))
      .flatMap((entry) => entry.transactionHashes)
      .map((hash, index) => [hash, index]),
  );
  const rank = (hash: string) => heldOrder.get(hash) ?? Number.MAX_SAFE_INTEGER;
  const replayed: (Replayed & { held: boolean })[] = [
    ...members.map((row) => ({ row, session: sessionOf.get(row.childMarket_id) ?? session, held: true })),
    ...late.map((row) => ({ row, session, held: false })),
  ].sort(
    (a, b) =>
      Number(a.row.timestamp - b.row.timestamp) ||
      Number(a.row.blockNumber - b.row.blockNumber) ||
      rank(a.row.transactionHash) - rank(b.row.transactionHash) ||
      a.row.transactionHash.localeCompare(b.row.transactionHash) ||
      Number(b.held) - Number(a.held),
  );

  const rowsOf = new Map<string, Replayed[]>();
  for (const each of replayed) {
    const rows = rowsOf.get(each.row.executor_id);
    if (rows === undefined) rowsOf.set(each.row.executor_id, [each]);
    else rows.push(each);
  }
  const heldById = new Map(held.map((entry) => [entry.id, entry]));

  for (const [executor, rows] of rowsOf) {
    const { entries, entryOf } = cut(group, executor, rows);
    const kept = new Set(entries.map((entry) => entry.id));

    for (const entry of entries) {
      if (!sameEntry(heldById.get(entry.id), entry)) context.GroupPrediction.set(entry);
    }
    for (const { row } of rows) {
      const id = entryOf.get(row.id);
      if (id !== row.groupPrediction_id) context.Prediction.set({ ...row, groupPrediction_id: id });
    }
    for (const entry of held) {
      if (entry.executor_id === executor && !kept.has(entry.id)) context.GroupPrediction.deleteUnsafe(entry.id);
    }
    const latest = entries.at(-1);
    if (latest !== undefined)
      context.GroupPredictionCursor.set({ id: cursorId(group, executor), current_id: latest.id });
  }
}

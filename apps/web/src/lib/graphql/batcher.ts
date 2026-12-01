import { createBatchingExecutor } from "@graphql-tools/batch-execute";
import type { AsyncExecutor, ExecutionResult } from "@graphql-tools/utils";
import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { create, windowedFiniteBatchScheduler } from "@yornaath/batshit";
import type { DocumentNode } from "graphql";
import { request, type Variables } from "graphql-request";

import { debouncedErrorToast } from "@/utils/toast";

import { env } from "@/config/env";

/**
 * Batches subgraph queries into a single HTTP request.
 */

type BatchedQuery = {
  id: string;
  document: TypedDocumentNode<unknown, Record<string, unknown>>;
  variables: Record<string, unknown>;
};

const SUBGRAPH_ERROR = "Could not load session data. Try again in a moment.";

async function send(document: DocumentNode, variables: Variables): Promise<unknown> {
  try {
    return await request<unknown, Variables>(env.SUBGRAPH_URL, document, variables);
  } catch (error) {
    console.error("Subgraph error:", error);
    debouncedErrorToast(SUBGRAPH_ERROR);

    throw error;
  }
}

const executor: AsyncExecutor = async ({ document, variables }) => {
  const data = await send(document, (variables ?? {}) as Variables);

  return { data } as ExecutionResult;
};

const batchExecutor = createBatchingExecutor(executor);

const batcher = create<{ id: string; result: unknown }[], BatchedQuery, unknown>({
  fetcher: async (queries) => {
    const results = await Promise.all(queries.map(({ document, variables }) => batchExecutor({ document, variables })));

    return results.map((result, index) => ({
      id: queries[index]!.id,
      result: (result as ExecutionResult).data,
    }));
  },
  resolver: (results, query) => results.find(({ id }) => id === query.id)?.result,
  scheduler: windowedFiniteBatchScheduler({ windowMs: 100, maxBatchSize: 5 }),
});

/**
 * Queries the subgraph, batched with anything else asked for at
 * the same moment.
 * Use it as a react-query `queryFn`.
 *
 * @example
 * useQuery({ queryKey: ["sessions"], queryFn: () => fetchGraphql(sessionsQuery) })
 */
export const fetchGraphql = async <TResult, TVariables extends Record<string, unknown>>(
  document: TypedDocumentNode<TResult, TVariables>,
  variables?: TVariables,
  options?: {
    /** Send in a request of its own: batched queries merge into one operation, which fails whole on one bad field. */
    alone?: boolean;
  },
): Promise<TResult> =>
  (options?.alone
    ? send(document, variables ?? {})
    : batcher.fetch({
        // the id is how a batched result finds its way back to this caller
        id: crypto.randomUUID(),
        document: document as BatchedQuery["document"],
        variables: variables ?? {},
      })) as Promise<TResult>;

export type GraphqlFetch = typeof fetchGraphql;

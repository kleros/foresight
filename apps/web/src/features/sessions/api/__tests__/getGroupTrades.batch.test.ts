import { parse } from "graphql";
import { request } from "graphql-request";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { fetchGroupTrades } from "../getGroupTrades";

vi.mock("graphql-request", () => ({ request: vi.fn() }));
vi.mock("@/config/env", () => ({ env: { SUBGRAPH_URL: "http://indexer.test/v1/graphql" } }));
vi.mock("@/utils/toast", () => ({ debouncedErrorToast: vi.fn() }));

const SESSION = parse(`
  query BatchSiblingSession($id: String!) {
    Session_by_pk(id: $id) {
      id
    }
  }
`);

/** An indexer still on the schema before groups: any operation naming GroupPrediction fails validation. */
function oldSchemaIndexer() {
  vi.mocked(request).mockImplementation(async (_url: unknown, document: unknown) => {
    const text = JSON.stringify(document);
    if (text.includes("GroupPrediction")) {
      throw new Error("field 'GroupPrediction' not found in type: 'query_root'");
    }
    const field = /(\w*Session_by_pk)/.exec(text)?.[1] ?? "Session_by_pk";
    return { [field]: { id: "s1" } };
  });
}

describe("the group trade history on an indexer behind the web's schema", () => {
  afterEach(() => vi.clearAllMocks());

  it("fails alone, leaving a query asked for in the same moment to succeed", async () => {
    oldSchemaIndexer();

    const [history, session] = await Promise.allSettled([
      fetchGroupTrades("group-1", ["s1"], undefined),
      fetchGraphql(SESSION, { id: "s1" }),
    ]);

    expect(history.status).toBe("rejected");
    expect(session).toEqual({ status: "fulfilled", value: { Session_by_pk: { id: "s1" } } });
  });
});

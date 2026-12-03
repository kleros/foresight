import { Kind, type DocumentNode } from "graphql";
import { request } from "graphql-request";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchGroupOf } from "../getSessionGroup";
import { fetchSessionStats } from "../getSessionStats";

vi.mock("graphql-request", () => ({ request: vi.fn() }));
vi.mock("@/config/env", () => ({ env: { SUBGRAPH_URL: "http://indexer.test/v1/graphql" } }));
vi.mock("@/utils/toast", () => ({ debouncedErrorToast: vi.fn() }));

const isDocument = (value: unknown): value is DocumentNode =>
  typeof value === "object" && value !== null && "definitions" in value;

/** Every top-level field the operation asks for, answered with no rows. */
const emptyRows = (document: DocumentNode) =>
  Object.fromEntries(
    document.definitions.flatMap((definition) =>
      definition.kind === Kind.OPERATION_DEFINITION
        ? definition.selectionSet.selections.flatMap((field) =>
            field.kind === Kind.FIELD ? [[field.alias?.value ?? field.name.value, []]] : [],
          )
        : [],
    ),
  );

/** An indexer still on the schema before groups: any operation naming SessionGroup fails validation. */
function oldSchemaIndexer() {
  vi.mocked(request).mockImplementation(async (_url: unknown, document: unknown) => {
    if (JSON.stringify(document).includes("SessionGroup")) {
      throw new Error("field 'SessionGroup' not found in type: 'query_root'");
    }
    return isDocument(document) ? emptyRows(document) : {};
  });
}

describe("the market page's group read on an indexer behind the web's schema", () => {
  afterEach(() => vi.clearAllMocks());

  it("fails alone, leaving the session stats asked for in the same moment to resolve", async () => {
    oldSchemaIndexer();

    const [group, stats] = await Promise.allSettled([
      fetchGroupOf("0xad66d2f7df4a6c6f2057c8eee61d620ec4387a44"),
      fetchSessionStats("14"),
    ]);

    expect(group.status).toBe("rejected");
    expect(stats.status).toBe("fulfilled");
  });
});

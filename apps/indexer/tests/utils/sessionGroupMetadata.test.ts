import { EXAMPLE_METADATA } from "@foresight/session-metadata";
import { describe, it } from "vitest";

import { parseSessionMetadata } from "../../src/utils/ipfs/fetchSessionMetadata";

const withGroup = (group: { key: string; title: string; index: number; count: number }) => ({
  ...EXAMPLE_METADATA,
  group,
});

describe("parseSessionMetadata, session group", () => {
  it("keeps a group with its key, title, index and count", (t) => {
    const cases = [
      { key: "k7Qz3vXp", title: "Devcon 8 events", index: 0, count: 3 },
      { key: "a", title: "Day 2", index: 1, count: 2 },
      { key: "0f1e2d3c4b5a69788796a5b4c3d2e1f0", title: "Événements — 第三天", index: 4, count: 5 },
      { key: "single", title: "One part", index: 0, count: 1 },
    ];

    for (const group of cases) {
      const document = withGroup(group);

      t.expect(parseSessionMetadata(document), group.key).toEqual(document);
    }
  });

  it("still reads a document without a group, and adds none", (t) => {
    const parsed = parseSessionMetadata(EXAMPLE_METADATA);

    t.expect(parsed).toEqual(EXAMPLE_METADATA);
    t.expect(parsed).not.toHaveProperty("group");
  });
});

// @vitest-environment node
import { print, type DocumentNode } from "graphql";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { fetchGroupOf, fetchSessionGroup } from "../getSessionGroup";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
const graphqlMock = vi.mocked(fetchGraphql);

beforeEach(() => graphqlMock.mockReset());

describe("fetchSessionGroup", () => {
  it("asks for the group by its id, its sessions in the order they claim", async () => {
    graphqlMock.mockResolvedValue({ SessionGroup: [] });
    await fetchSessionGroup("0xd-devcon 9");

    const [document, variables] = graphqlMock.mock.calls[0]!;
    expect(variables).toEqual({ id: "0xd-devcon 9" });
    expect(print(document as DocumentNode).replace(/\s+/g, " ")).toContain(
      "sessions(order_by: [{groupIndex: asc}, {id: asc}])",
    );
  });

  it("lists every member the indexer links to the group, in the order it serves them", async () => {
    graphqlMock.mockResolvedValue({
      SessionGroup: [
        {
          id: "0xd-devcon-8",
          title: "Devcon 8 events",
          sessions: [
            { id: "14", parentMarket: "0xad66d2f7df4a6c6f2057c8eee61d620ec4387a44" },
            { id: "13", parentMarket: "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c" },
          ],
        },
      ],
    });

    expect(await fetchSessionGroup("0xd-devcon-8")).toEqual({
      id: "0xd-devcon-8",
      title: "Devcon 8 events",
      members: [
        { id: "14", parentMarket: "0xad66d2f7df4a6c6f2057c8eee61d620ec4387a44" },
        { id: "13", parentMarket: "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c" },
      ],
    });
  });

  it("lists all of a group's three sessions, in the order it serves them", async () => {
    const sessions = ["15", "13", "14"].map((id) => ({ id, parentMarket: `0x${id.padStart(40, "a")}` }));
    graphqlMock.mockResolvedValue({ SessionGroup: [{ id: "0xd-devcon-8", title: "Devcon 8 events", sessions }] });

    expect((await fetchSessionGroup("0xd-devcon-8"))?.members).toEqual(sessions);
  });

  it("is null where the indexer holds no such group", async () => {
    graphqlMock.mockResolvedValue({ SessionGroup: [] });

    expect(await fetchSessionGroup("0xd-none")).toBeNull();
  });
});

describe("fetchGroupOf", () => {
  const PARENT = "0x6D7B44C1904F261538D8BF36E27909C2AB420B2C";

  it("asks for the groups holding the session by its lowercase parent market", async () => {
    graphqlMock.mockResolvedValue({ SessionGroup: [] });

    expect(await fetchGroupOf(PARENT)).toBeNull();
    expect(graphqlMock.mock.calls[0]![1]).toEqual({ where: { parentMarket: { _eq: PARENT.toLowerCase() } } });
  });

  it("names the group by its title, or by its event count where it has none", async () => {
    const sessions = [
      { outcomeCount: "5", itemNamePlural: "Films" },
      { outcomeCount: "10", itemNamePlural: "Films" },
    ];
    graphqlMock.mockResolvedValueOnce({ SessionGroup: [{ id: "0xd-k", title: "Harbour festival", sessions }] });
    graphqlMock.mockResolvedValueOnce({ SessionGroup: [{ id: "0xd-k", title: "", sessions }] });

    expect(await fetchGroupOf(PARENT)).toEqual({ id: "0xd-k", title: "Harbour festival" });
    expect(await fetchGroupOf(PARENT)).toEqual({ id: "0xd-k", title: "15 films" });
  });
});

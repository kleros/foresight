import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionColumns } from "@/features/sessions/utils/__tests__/fixtures";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { makeQueryClient } from "@/lib/query";

import { SessionBrowser } from "@/app/(homepage)/_components/SessionBrowser";

/**
 * Acceptance A5 of issue 2026-11-26-foresight-session-groups-2-group-page: the homepage lists a group once, by
 * its sessions found in the indexer.
 */

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/config/ipfs", () => ({ IPFS_GATEWAY: "https://cdn.example.link/ipfs" }));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => "0xfac7000000000000000000000000000000000001",
}));
vi.mock("@/features/resolution/api/getSessionResolution", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/resolution/api/getSessionResolution")>()),
  fetchSessionResolution: vi.fn(),
}));

const graphqlMock = vi.mocked(fetchGraphql);
const resolutionMock = vi.mocked(fetchSessionResolution);

const DEPLOYER = sessionColumns.deployer;
const GROUP_TITLE = "Devcon 8 events";

/** The indexer's SessionGroup for the curated Devcon table, as the schema holds it. */
const DEVCON_GROUP = {
  id: `${DEPLOYER}-devcon-8`,
  deployer: DEPLOYER,
  key: "devcon-8",
  title: GROUP_TITLE,
  count: 3,
  found: 3,
  chainId: 100,
  factory: "0xfac7000000000000000000000000000000000001",
  collateralToken: "0xaf204776c7245bf4147c2612bf6e5972ee483701",
};

const sessionRow = (id: string, parentMarket: string, title: string, outcomeCount: number) => ({
  ...sessionColumns,
  id,
  parentMarket,
  title,
  itemNamePlural: "Events",
  outcomeCount: String(outcomeCount),
  keyword: title.toLowerCase(),
  group: null,
  group_id: null,
  groupIndex: null,
  groupStatus: null,
});

const devconMember = (id: string, parentMarket: string, title: string, outcomeCount: number, index: number) => ({
  ...sessionRow(id, parentMarket, title, outcomeCount),
  group: DEVCON_GROUP,
  group_id: DEVCON_GROUP.id,
  groupIndex: index,
  groupStatus: "member",
});

type IndexedRow = ReturnType<typeof sessionRow> | ReturnType<typeof devconMember>;

const DEVCON = [
  devconMember("13", "0x6d7b44c1904f261538d8bf36e27909c2ab420b2c", "Devcon 8 events, Sun 1 – Tue 3 Nov", 27, 0),
  devconMember("14", "0xad66d2f7df4a6c6f2057c8eee61d620ec4387a44", "Devcon 8 events, Wed 4 Nov", 24, 1),
  devconMember("15", "0x2156d7c5ff280c87f0c9690c0f20a9a8f984a9e9", "Devcon 8 events, Thu 5 – Sat 7 Nov", 24, 2),
];
const ATTENDANCE = sessionRow("9", "0xd1d81ec6c50cac45c9930f31f837b62eedfaefc4", "DevCon Side Event - Attendance", 4);

/** Answers every listing read, whether it asks for sessions or for groups with their sessions. */
function indexerHolds(rows: IndexedRow[]) {
  const members = rows.filter((row) => row.group_id === DEVCON_GROUP.id);
  const groups = members.length > 0 ? [{ ...DEVCON_GROUP, found: members.length, sessions: members }] : [];
  graphqlMock.mockResolvedValue({
    SessionCounter: [{ count: rows.length }],
    Session: rows,
    SessionGroup: groups,
  });
}

function renderHomepage() {
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SessionBrowser />
    </QueryClientProvider>,
  );
}

const groupCards = () => screen.queryAllByRole("link", { name: new RegExp(GROUP_TITLE) });

beforeEach(() => {
  graphqlMock.mockReset();
  resolutionMock.mockReset();
  resolutionMock.mockResolvedValue({ parent: { resolved: false }, children: {} });
});

describe("the homepage lists a session group once", () => {
  it("shows the Devcon group as one card, beside an ungrouped session's own card", async () => {
    indexerHolds([...DEVCON, ATTENDANCE]);
    renderHomepage();

    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ }, { timeout: 4_000 });
    expect(groupCards()).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /Wed 4 Nov/ })).toBeNull();
  });

  it("shows one card for the members the indexer found, though fewer than the group's count", async () => {
    indexerHolds([DEVCON[0]!, DEVCON[2]!, ATTENDANCE]);
    renderHomepage();

    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ }, { timeout: 4_000 });
    expect(groupCards()).toHaveLength(1);
  });

  it("keeps ungrouped sessions one card each", async () => {
    indexerHolds([
      ATTENDANCE,
      sessionRow("8", "0xf094a219f85fc9880362fe096bd489bccb9b5359", "DevCon Side Event - Satisfaction", 3),
    ]);
    renderHomepage();

    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ }, { timeout: 4_000 });
    expect(screen.getAllByRole("link", { name: /DevCon Side Event/ })).toHaveLength(2);
    expect(groupCards()).toHaveLength(0);
  });
});

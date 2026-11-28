import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { print, type DocumentNode, type OperationDefinitionNode } from "graphql";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionColumns } from "@/features/sessions/utils/__tests__/fixtures";
import { PER_PAGE } from "@/features/sessions/utils/listing";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { makeQueryClient } from "@/lib/query";

import { SessionBrowser } from "@/app/(homepage)/_components/SessionBrowser";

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

const row = (id: string, title: string, outcomeCount: number) => ({
  ...sessionColumns,
  id,
  parentMarket: `0x${id.padStart(40, "0")}`,
  title,
  itemNamePlural: "Events",
  outcomeCount: String(outcomeCount),
  keyword: title.toLowerCase(),
});

const DEVCON = {
  id: `${DEPLOYER}-devcon-8`,
  title: "Devcon 8 events",
  sessions: [row("13", "Devcon day 1", 27), row("14", "Devcon day 2", 24)],
};
const SIDE = {
  id: `${DEPLOYER}-side events`,
  title: "Side events week",
  sessions: [row("21", "Side day 1", 4), row("22", "Side day 2", 3)],
};
const ALONE = row("9", "DevCon Side Event - Attendance", 4);

const queryName = (document: DocumentNode) =>
  document.definitions.find((d): d is OperationDefinitionNode => d.kind === "OperationDefinition")?.name?.value;

/** The indexer as it answers: the groups query, and the sessions query with grouped sessions left out. */
function indexerHolds(groups: (typeof DEVCON)[], ungrouped: ReturnType<typeof row>[]) {
  graphqlMock.mockImplementation(async (document) =>
    queryName(document) === "SessionGroups"
      ? { SessionGroup: groups }
      : { SessionCounter: [{ count: ungrouped.length }], Session: ungrouped },
  );
}

function renderHomepage() {
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SessionBrowser />
    </QueryClientProvider>,
  );
}

const sessionsCall = () => graphqlMock.mock.calls.find(([document]) => queryName(document) === "Sessions")!;

beforeEach(() => {
  graphqlMock.mockReset();
  resolutionMock.mockReset();
  resolutionMock.mockResolvedValue({ parent: { resolved: false }, children: {} });
});

describe("the homepage lists each session group as one card", () => {
  it("shows two groups on one page, each linking to its own group page", async () => {
    indexerHolds([DEVCON, SIDE], [ALONE]);
    renderHomepage();

    const devcon = await screen.findByRole("link", { name: /Devcon 8 events/ }, { timeout: 4_000 });
    const side = screen.getByRole("link", { name: /Side events week/ });
    expect(devcon.getAttribute("href")).toBe(`/group/${encodeURIComponent(DEVCON.id)}`);
    expect(side.getAttribute("href")).toBe(`/group/${encodeURIComponent(SIDE.id)}`);
    expect(screen.getByRole("link", { name: /DevCon Side Event - Attendance/ })).toBeTruthy();
  });

  it("counts every member's events on the group's card, and lists no member alone", async () => {
    indexerHolds([DEVCON], [ALONE]);
    renderHomepage();

    const card = await screen.findByRole("link", { name: /Devcon 8 events/ }, { timeout: 4_000 });
    expect(card.textContent).toContain("51 Events");
    expect(card.textContent).toContain("2 sessions");
    expect(screen.queryByRole("link", { name: /Devcon day/ })).toBeNull();
  });

  it("drops a grouped session the sessions read still returns", async () => {
    indexerHolds([DEVCON], [ALONE, DEVCON.sessions[0]!]);
    renderHomepage();

    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ }, { timeout: 4_000 });
    expect(screen.queryByRole("link", { name: /Devcon day 1/ })).toBeNull();
    expect(screen.getAllByRole("link", { name: /Devcon 8 events/ })).toHaveLength(1);
  });

  it("asks for ungrouped sessions only, filling the page the group cards leave", async () => {
    indexerHolds([DEVCON, SIDE], [ALONE]);
    renderHomepage();

    await screen.findByRole("link", { name: /Devcon 8 events/ }, { timeout: 4_000 });
    const [document, variables] = sessionsCall();
    expect(print(document).replace(/\s+/g, " ")).toContain("where: {_and: [$where, {group_id: {_is_null: true}}]}");
    expect(variables).toMatchObject({ limit: PER_PAGE - 2 + 1, offset: 0 });
  });

  it("reads no parent resolution for a group card", async () => {
    indexerHolds([DEVCON], [ALONE]);
    renderHomepage();

    await screen.findByRole("link", { name: /Devcon 8 events/ }, { timeout: 4_000 });
    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ });
    expect(resolutionMock.mock.calls.map(([, request]) => String(request.sessionId))).toEqual(["9"]);
  });
});

import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { print, type DocumentNode, type OperationDefinitionNode } from "graphql";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionColumns } from "@/features/sessions/utils/__tests__/fixtures";
import { HIDDEN_PARENT_MARKETS } from "@/features/sessions/utils/curatedListing";
import { PER_PAGE } from "@/features/sessions/utils/listing";

import { shortenAddress } from "@/utils/address";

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
function indexerHolds(
  groups: (typeof DEVCON)[],
  ungrouped: ReturnType<typeof row>[],
  deployed = ungrouped.length + groups.reduce((sum, group) => sum + group.sessions.length, 0),
) {
  graphqlMock.mockImplementation(async (document) =>
    queryName(document) === "SessionGroups"
      ? { SessionGroup: groups }
      : queryName(document) === "LiquidSessions"
        ? { Session: [] }
        : { SessionCounter: [{ count: deployed }], Session: ungrouped },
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
    expect(card.textContent).toContain("2 questions in one market");
    for (const leak of ["devcon-8", DEPLOYER, shortenAddress(DEPLOYER)]) expect(card.textContent).not.toContain(leak);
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

  it("leaves out the hidden parent markets and nothing else", async () => {
    indexerHolds([DEVCON], [ALONE]);
    renderHomepage();

    await screen.findByRole("link", { name: /Devcon 8 events/ }, { timeout: 4_000 });
    const [, variables] = sessionsCall();
    expect(variables).toMatchObject({ where: { parentMarket: { _nin: HIDDEN_PARENT_MARKETS } } });
    expect(HIDDEN_PARENT_MARKETS).toContain("0x8c56c7f9e95162661842c272c7acaf1693062ec3");
    expect(HIDDEN_PARENT_MARKETS).toContain("0xa2e96fd8de04e54eb7e0a1f9eea2e0006ad28259");
  });

  it("reads its members' parent resolutions for a group card, never the card's own id", async () => {
    indexerHolds([DEVCON], [ALONE]);
    renderHomepage();

    await screen.findByRole("link", { name: /Devcon 8 events/ }, { timeout: 4_000 });
    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ });
    await waitFor(() =>
      expect(resolutionMock.mock.calls.map(([, request]) => String(request.sessionId)).sort()).toEqual([
        "13",
        "14",
        "9",
      ]),
    );
  });

  it("reaches every group-only search page without repeating earlier cards", async () => {
    const user = userEvent.setup();
    const groups = Array.from({ length: PER_PAGE * 2 + 1 }, (_, index) => ({
      id: `${DEPLOYER}-conference-${index}`,
      title: `Conference ${index + 1}`,
      sessions: [row(String(100 + index), `Conference session ${index + 1}`, 3)],
    }));
    indexerHolds(groups, []);
    renderHomepage();
    fireEvent.change(screen.getByPlaceholderText("Search sessions"), { target: { value: "conference" } });

    await screen.findByText(`${PER_PAGE}+ matching sessions`);
    expect(screen.getAllByRole("link").map((card) => card.getAttribute("href"))).toEqual(
      groups.slice(0, PER_PAGE).map((group) => `/group/${encodeURIComponent(group.id)}`),
    );

    await user.click(screen.getByRole("button", { name: "2" }));

    await screen.findByText(`${PER_PAGE * 2}+ matching sessions`);
    expect(screen.getAllByRole("link").map((card) => card.getAttribute("href"))).toEqual(
      groups.slice(PER_PAGE, PER_PAGE * 2).map((group) => `/group/${encodeURIComponent(group.id)}`),
    );

    await user.click(screen.getByRole("button", { name: "3" }));

    await screen.findByText(`${groups.length} matching sessions`);
    expect(screen.getAllByRole("link").map((card) => card.getAttribute("href"))).toEqual([
      `/group/${encodeURIComponent(groups.at(-1)!.id)}`,
    ]);
    expect(screen.queryByRole("button", { name: "4" })).toBeNull();
  });

  it("counts a group card once in the displayed total, replacing its listed members", async () => {
    const listed = [0, 1, 2, 3, 4].map((index) => row(String(100 + index), `Listed session ${index + 1}`, 3));
    indexerHolds([{ ...DEVCON, sessions: listed.slice(2) }], listed.slice(0, 2), listed.length);
    renderHomepage();

    await screen.findByRole("link", { name: /Devcon 8 events/ });
    const cards = screen.getAllByRole("link");
    expect(screen.getByText(`1–${cards.length} of ${cards.length} sessions`)).toBeInTheDocument();
  });
});

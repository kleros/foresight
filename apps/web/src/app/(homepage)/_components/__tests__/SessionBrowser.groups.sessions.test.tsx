import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionColumns } from "@/features/sessions/utils/__tests__/fixtures";
import { LISTED_PARENT_MARKETS } from "@/features/sessions/utils/curatedListing";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { makeQueryClient } from "@/lib/query";

import { paths } from "@/config/paths";

import { SessionBrowser } from "@/app/(homepage)/_components/SessionBrowser";
import type { ParentResolution } from "@/types/sessionResolution";

/**
 * Acceptance A5 of issue 2026-11-26-foresight-session-groups-2-group-page, under the listing's filters: a group card
 * counts and resolves every member the indexer holds, whichever members the search or status matched.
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

const GROUP_ID = `${sessionColumns.deployer}-devcon-8`;
const PAST = "1700000000";
const FUTURE = "4100000000";

const row = (
  id: string,
  parentMarket: string,
  title: string,
  outcomeCount: number,
  openingTime: string,
  group: boolean,
) => ({
  ...sessionColumns,
  id,
  parentMarket,
  title,
  itemNamePlural: "Events",
  outcomeCount: String(outcomeCount),
  keyword: title.toLowerCase(),
  openingTime,
  group_id: group ? GROUP_ID : null,
});

const [M13, M14, M15, SATISFACTION, ATTENDANCE] = LISTED_PARENT_MARKETS as [string, string, string, string, string];
const ROWS = [
  row("13", M13, "Devcon 8 events, Sun 1 – Tue 3 Nov", 27, PAST, true),
  row("14", M14, "Devcon 8 events, Wed 4 Nov", 24, FUTURE, true),
  row("15", M15, "Devcon 8 events, Thu 5 – Sat 7 Nov", 24, FUTURE, true),
  row("9", ATTENDANCE, "DevCon Side Event - Attendance", 4, FUTURE, false),
  row("8", SATISFACTION, "DevCon Side Event - Satisfaction", 3, FUTURE, false),
];

type Where = { keyword: { _ilike: string }; openingTime?: { _gt?: string; _lte?: string } };

/** What Hasura answers: the matching sessions, and each group holding one, with every member it links. */
function answerListing(_document: unknown, variables: unknown) {
  const where = (variables as { where: Where }).where;
  const term = where.keyword._ilike.replaceAll("%", "").toLowerCase();
  const matches = (each: (typeof ROWS)[number]) =>
    each.keyword.includes(term) &&
    (where.openingTime?._lte === undefined || Number(each.openingTime) <= Number(where.openingTime._lte));
  const sessions = ROWS.filter(matches);
  const grouped = ROWS.filter((each) => each.group_id === GROUP_ID);
  return Promise.resolve({
    SessionCounter: [{ count: ROWS.length }],
    Session: sessions,
    SessionGroup: sessions.some((each) => each.group_id === GROUP_ID)
      ? [{ id: GROUP_ID, title: "Devcon 8 events", sessions: grouped }]
      : [],
  });
}

const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, ...Array.from({ length: 27 }, () => 0n)],
  payoutDenominator: 1n,
};

function resolve(ids: string[]) {
  resolutionMock.mockImplementation(async (_client, request) => ({
    parent: ids.includes(String(request.sessionId)) ? RESOLVED : { resolved: false },
    children: {},
  }));
}

function renderHomepage() {
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SessionBrowser />
    </QueryClientProvider>,
  );
}

const groupCard = () => screen.getByRole("link", { name: /^Devcon 8 events/ });
const resolvedSection = () => screen.queryByRole("heading", { name: "Resolved" });

beforeEach(() => {
  graphqlMock.mockReset();
  graphqlMock.mockImplementation(answerListing as typeof fetchGraphql);
  resolutionMock.mockReset();
  resolve([]);
});

describe("a group card on the homepage", () => {
  it("links to the group page and counts every member's events", async () => {
    renderHomepage();

    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ }, { timeout: 4_000 });
    expect(screen.getAllByRole("link", { name: /Devcon 8 events/ })).toHaveLength(1);
    expect(groupCard()).toHaveAttribute("href", paths.group.getHref(GROUP_ID));
    expect(within(groupCard()).getByText("75 Events")).toBeInTheDocument();
  });

  it("counts the group as one card in the listing total, beside the three legacy sessions", async () => {
    renderHomepage();

    expect(await screen.findByText("1–6 of 6 sessions", {}, { timeout: 4_000 })).toBeInTheDocument();
  });

  it("keeps every member's events when a search matches one member", async () => {
    renderHomepage();
    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ }, { timeout: 4_000 });

    await userEvent.type(screen.getByRole("searchbox", { name: "Search sessions" }), "Wed 4 Nov");

    await waitFor(() => expect(screen.queryByRole("link", { name: /DevCon Side Event/ })).toBeNull(), {
      timeout: 4_000,
    });
    expect(screen.getAllByRole("link", { name: /Devcon 8 events/ })).toHaveLength(1);
    expect(within(groupCard()).getByText("75 Events")).toBeInTheDocument();
  });

  it("does not list a group as resolved when the Closed filter matches only its resolved member", async () => {
    resolve(["13"]);
    renderHomepage();
    await screen.findByRole("link", { name: /DevCon Side Event - Attendance/ }, { timeout: 4_000 });

    await userEvent.click(screen.getByRole("button", { name: "Closed" }));

    await waitFor(() => expect(screen.queryByRole("link", { name: /DevCon Side Event/ })).toBeNull(), {
      timeout: 4_000,
    });
    await waitFor(() => expect(resolutionMock).toHaveBeenCalledTimes(3 + 2));
    expect(within(groupCard()).getByText("75 Events")).toBeInTheDocument();
    expect(resolvedSection()).toBeNull();
  });

  it("lists the group as resolved once every member has resolved", async () => {
    resolve(["13", "14", "15"]);
    renderHomepage();

    await waitFor(() => expect(resolvedSection()).not.toBeNull(), { timeout: 4_000 });
    const section = resolvedSection()!.closest("section")!;
    expect(within(section).getByRole("link", { name: /^Devcon 8 events/ })).toBeInTheDocument();
  });

  it("shows status unknown when one member's resolution read fails", async () => {
    resolutionMock.mockImplementation(async (_client, request) => {
      if (request.sessionId === 14n) throw new Error("RPC unavailable");
      return { parent: RESOLVED, children: {} };
    });
    renderHomepage();

    await waitFor(() => expect(within(groupCard()).getByText("Status unknown")).toBeInTheDocument(), {
      timeout: 4_000,
    });
    expect(within(groupCard()).getByText("75 Events")).toBeInTheDocument();
    expect(within(groupCard()).queryByText("Resolved")).toBeNull();
  });
});

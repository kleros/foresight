import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution, type ParentResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionColumns } from "@/features/sessions/utils/__tests__/fixtures";
import { LISTED_PARENT_MARKETS } from "@/features/sessions/utils/curatedListing";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { makeQueryClient } from "@/lib/query";

import { SessionBrowser } from "@/app/(homepage)/_components/SessionBrowser";

/** A group card reads every member's parent; it is resolved once all of them are. */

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

const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n],
  payoutDenominator: 1n,
};

const GROUP = { id: "0xdeployer-talks", title: "Grouped talks" };

const row = (id: string, title: string, group: typeof GROUP | null) => ({
  ...sessionColumns,
  id,
  parentMarket: `0x${id.padStart(40, "0")}`,
  title,
  itemNamePlural: "Talks",
  outcomeCount: "2",
  keyword: title.toLowerCase(),
  group,
});

const ROWS = [row("21", "Morning talks", GROUP), row("22", "Evening talks", GROUP), row("23", "Solo talks", null)];

/** The indexer's answer to both listing reads: the matching sessions, and every member of their groups. */
const indexerHolds = (sessions: readonly object[], members: readonly object[]) =>
  graphqlMock.mockResolvedValue({
    SessionCounter: [{ count: sessions.length }],
    Session: sessions,
    SessionGroup: [{ id: GROUP.id, sessions: members }],
  });

function answerResolution(byId: Record<string, ParentResolution | Error>) {
  resolutionMock.mockImplementation((_client, request) => {
    const answer = byId[String(request.sessionId)] ?? { resolved: false };
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ parent: answer, children: {} });
  });
}

function renderHomepage() {
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SessionBrowser />
    </QueryClientProvider>,
  );
}

const read = (id: bigint) => resolutionMock.mock.calls.some(([, request]) => request.sessionId === id);

beforeEach(() => {
  graphqlMock.mockReset();
  resolutionMock.mockReset();
  indexerHolds(ROWS, ROWS.slice(0, 2));
});

describe("a group card's resolution", () => {
  it("sends a listing read that selects each session's group", async () => {
    answerResolution({});
    renderHomepage();

    await screen.findByRole("link", { name: /Grouped talks/ });
    const [document] = graphqlMock.mock.calls[0]!;
    expect(JSON.stringify(document)).toContain('"value":"group"');
  });

  it("is listed under Resolved once every member resolved", async () => {
    answerResolution({ "21": RESOLVED, "22": RESOLVED });
    renderHomepage();

    await screen.findByRole("heading", { name: "Resolved" }, { timeout: 4_000 });
    expect(screen.getByRole("link", { name: /Grouped talks/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Grouped talks/ }).textContent).toContain("4 Talks");
  });

  it("stays among the open sessions while one member has not resolved", async () => {
    answerResolution({ "21": RESOLVED, "23": RESOLVED });
    renderHomepage();

    await screen.findByRole("heading", { name: "Resolved" }, { timeout: 4_000 });
    const heading = screen.getByRole("heading", { name: "Resolved" });
    const group = screen.getByRole("link", { name: /Grouped talks/ });
    expect(Boolean(group.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(read(21n) && read(22n)).toBe(true);
  });

  it("shows the resolution as unknown where a member's read failed", async () => {
    answerResolution({ "21": RESOLVED, "22": new Error("HTTP request failed") });
    renderHomepage();

    await waitFor(() => expect(read(22n)).toBe(true));
    const group = await screen.findByRole("link", { name: /Grouped talks/ });
    await waitFor(() => expect(group.textContent).toMatch(/unknown/i), { timeout: 8_000 });
  }, 10_000);

  it("counts and reads every indexed member where the listing matched only one of them", async () => {
    // a search for one member's title returns that member alone; its resolved sibling is not on the page
    indexerHolds([ROWS[1]!, ROWS[2]!], ROWS.slice(0, 2));
    answerResolution({ "21": RESOLVED, "23": RESOLVED });
    renderHomepage();

    await screen.findByRole("heading", { name: "Resolved" }, { timeout: 4_000 });
    const heading = screen.getByRole("heading", { name: "Resolved" });
    const group = screen.getByRole("link", { name: /Grouped talks/ });
    expect(group.textContent).toContain("4 Talks");
    expect(Boolean(group.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(read(21n) && read(22n)).toBe(true);
  });

  it("is listed under Resolved where every indexed member resolved, though only one matched", async () => {
    indexerHolds([ROWS[0]!], ROWS.slice(0, 2));
    answerResolution({ "21": RESOLVED, "22": RESOLVED });
    renderHomepage();

    await screen.findByRole("heading", { name: "Resolved" }, { timeout: 4_000 });
    expect(screen.getByRole("link", { name: /Grouped talks/ }).textContent).toContain("4 Talks");
  });
});

describe("the listing count", () => {
  it("counts a group's members on the page as its one card", async () => {
    const [satisfaction, attendance, ...devcon] = LISTED_PARENT_MARKETS;
    const members = devcon.map((parentMarket, index) => ({
      ...row(String(13 + index), `Day ${index}`, GROUP),
      parentMarket,
    }));
    indexerHolds(
      [
        ...members,
        { ...row("9", "Attendance", null), parentMarket: attendance },
        { ...row("8", "Satisfaction", null), parentMarket: satisfaction },
      ],
      members,
    );
    answerResolution({});
    renderHomepage();

    await screen.findByRole("link", { name: /Grouped talks/ });
    // three indexed cards and the three legacy Movies sessions
    expect(screen.getByText("1–6 of 6 sessions")).toBeInTheDocument();
  });
});

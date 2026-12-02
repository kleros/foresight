import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import type { DocumentNode, OperationDefinitionNode } from "graphql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution } from "@/features/resolution/api/getSessionResolution";
import { SessionCard } from "@/features/sessions/components/SessionCard";
import { sessionColumns } from "@/features/sessions/utils/__tests__/fixtures";
import { legacySessions } from "@/features/sessions/utils/curatedListing";
import { boundarySeconds } from "@/features/sessions/utils/listing";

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

/** 2025-09-03, already past. */
const PAST = "1756900800";

const row = (id: string, title: string) => ({
  ...sessionColumns,
  id,
  parentMarket: `0x${id.padStart(40, "0")}`,
  title,
  keyword: title.toLowerCase(),
  openingTime: PAST,
});

const LIQUID = row("11", "Liquid talks");
const DRAINED = row("12", "Drained talks");
const GROUP_LIQUID = { id: "group-liquid", title: "Liquid group", sessions: [row("21", "Liquid day")] };
const GROUP_DRAINED = { id: "group-drained", title: "Drained group", sessions: [row("31", "Drained day")] };

const queryName = (document: DocumentNode) =>
  document.definitions.find((d): d is OperationDefinitionNode => d.kind === "OperationDefinition")?.name?.value;

/** Answers the liquidity read with the sessions in `liquid`, and the listing with every row. */
function indexer(liquid: () => string[] = () => ["11", "21"]) {
  graphqlMock.mockImplementation(async (document) => {
    if (queryName(document) === "LiquidSessions") return { Session: liquid().map((id) => ({ id })) };
    if (queryName(document) === "SessionGroups") return { SessionGroup: [GROUP_LIQUID, GROUP_DRAINED] };
    return { SessionCounter: [{ count: 2 }], Session: [LIQUID, DRAINED] };
  });
}

function badgeOf(name: RegExp) {
  return within(screen.getByRole("link", { name })).getByText(/^(Trading|Closed|Resolved|Status unknown)$/).textContent;
}

beforeEach(() => {
  graphqlMock.mockReset();
  resolutionMock.mockReset();
  resolutionMock.mockResolvedValue({ parent: { resolved: false }, children: {} });
});

describe("the homepage badges a session past its date by its pools' liquidity", () => {
  it("shows Trading where a pool holds liquidity and Closed where none does", async () => {
    indexer();
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <SessionBrowser />
      </QueryClientProvider>,
    );

    await screen.findByText("Liquid talks", undefined, { timeout: 4_000 });
    await screen.findAllByText(/^(Trading|Closed)$/, undefined, { timeout: 4_000 });
    await vi.waitFor(() => expect(badgeOf(/Liquid talks/)).toBe("Trading"), { timeout: 4_000 });
    expect(badgeOf(/Drained talks/)).toBe("Closed");
    expect(badgeOf(/Liquid group/)).toBe("Trading");
    expect(badgeOf(/Drained group/)).toBe("Closed");
  });
});

describe("the homepage reads liquidity again while it stays open", () => {
  afterEach(() => vi.useRealTimers());

  it("turns a card from Trading to Closed once its pools drain", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let liquid = ["11", "21"];
    indexer(() => liquid);
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <SessionBrowser />
      </QueryClientProvider>,
    );
    await vi.waitFor(() => expect(badgeOf(/Liquid talks/)).toBe("Trading"), { timeout: 4_000 });
    expect(badgeOf(/Liquid group/)).toBe("Trading");

    liquid = [];
    await vi.advanceTimersByTimeAsync(31_000);

    await vi.waitFor(() => expect(badgeOf(/Liquid talks/)).toBe("Closed"), { timeout: 4_000 });
    expect(badgeOf(/Liquid group/)).toBe("Closed");
  });

  it("keeps the cards when a later read of the listing fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    indexer();
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <SessionBrowser />
      </QueryClientProvider>,
    );
    await screen.findByText("Liquid talks", undefined, { timeout: 4_000 });

    const before = graphqlMock.mock.calls.length;
    graphqlMock.mockRejectedValue(new Error("indexer timed out"));
    await vi.advanceTimersByTimeAsync(31_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(graphqlMock.mock.calls.length).toBeGreaterThanOrEqual(before + 3);

    expect(screen.getByText("Liquid talks")).toBeInTheDocument();
    expect(screen.queryByText(/Could not load sessions/)).toBeNull();
  });
});

describe("a card whose resolution read has not answered", () => {
  it("is badged by its date and liquidity", async () => {
    resolutionMock.mockReturnValue(new Promise(() => {}));
    indexer();
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <SessionBrowser />
      </QueryClientProvider>,
    );

    await vi.waitFor(() => expect(badgeOf(/Liquid talks/)).toBe("Trading"), { timeout: 4_000 });
    expect(badgeOf(/Drained talks/)).toBe("Closed");
    expect(badgeOf(/Drained group/)).toBe("Closed");
  });
});

describe("a failed liquidity read", () => {
  it("keeps the listed cards and shows the unknown chip on those past their date", async () => {
    graphqlMock.mockImplementation(async (document) => {
      if (queryName(document) === "LiquidSessions") throw new Error("indexer timed out");
      if (queryName(document) === "SessionGroups") return { SessionGroup: [GROUP_DRAINED] };
      return { SessionCounter: [{ count: 1 }], Session: [DRAINED] };
    });
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <SessionBrowser />
      </QueryClientProvider>,
    );

    await screen.findByText("Drained talks", undefined, { timeout: 4_000 });
    await vi.waitFor(() => expect(badgeOf(/Drained talks/)).toBe("Status unknown"), { timeout: 4_000 });
    expect(badgeOf(/Drained group/)).toBe("Status unknown");
    expect(screen.queryByText(/Could not load sessions/)).toBeNull();
  });
});

describe("a legacy session's badge", () => {
  it("is Closed on every legacy session the Closed filter lists, and Trading on every one the Trading filter lists", () => {
    const boundary = boundarySeconds(Date.now());
    let listed = 0;
    for (const [state, badge] of [
      ["closed", "Closed"],
      ["open", "Trading"],
    ] as const) {
      for (const session of legacySessions({ query: "", state }, boundary)) {
        const { unmount } = render(<SessionCard session={session} />);
        expect(within(screen.getByRole("link")).getByText(/^(Trading|Closed|Resolved)$/)).toHaveTextContent(badge);
        unmount();
        listed += 1;
      }
    }
    expect(listed).toBe(legacySessions({ query: "", state: "all" }, boundary).length);
  });
});

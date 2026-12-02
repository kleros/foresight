import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { DocumentNode, OperationDefinitionNode } from "graphql";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSessionResolution } from "@/features/resolution/api/getSessionResolution";
import { sessionColumns } from "@/features/sessions/utils/__tests__/fixtures";

import { fetchGraphql } from "@/lib/graphql/batcher";
import { makeQueryClient } from "@/lib/query";

import { SessionBrowser } from "@/app/(homepage)/_components/SessionBrowser";
import type { ParentResolution } from "@/types/sessionResolution";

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

const PAST = "1756900800";
const FUTURE = "4102444800";

const RESOLVED: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n, 0n],
  payoutDenominator: 1n,
};

const row = (id: string, title: string, openingTime: string) => ({
  ...sessionColumns,
  id,
  parentMarket: `0x${id.padStart(40, "0")}`,
  title,
  keyword: title.toLowerCase(),
  openingTime,
});

const queryName = (document: DocumentNode) =>
  document.definitions.find((d): d is OperationDefinitionNode => d.kind === "OperationDefinition")?.name?.value;

function renderGroup(openingTime: string, answers: Record<string, ParentResolution | { resolved: false } | Error>) {
  const group = {
    id: "devcon",
    title: "Devcon group",
    sessions: [row("13", "Devcon day 1", openingTime), row("14", "Devcon day 2", openingTime)],
  };
  graphqlMock.mockImplementation(async (document) =>
    queryName(document) === "SessionGroups"
      ? { SessionGroup: [group] }
      : { SessionCounter: [{ count: 0 }], Session: [] },
  );
  resolutionMock.mockImplementation(async (_, request) => {
    const parent = answers[String(request.sessionId)] ?? { resolved: false };
    if (parent instanceof Error) throw parent;
    return { parent, children: {} };
  });
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SessionBrowser />
    </QueryClientProvider>,
  );
}

const badge = () =>
  within(screen.getByRole("link", { name: /Devcon group/ })).getByText(/^(Trading|Closed|Resolved|Status unknown)$/)
    .textContent;

const settled = (ids: string[]) =>
  waitFor(() => expect(resolutionMock.mock.calls.map(([, request]) => String(request.sessionId)).sort()).toEqual(ids));

beforeEach(() => {
  graphqlMock.mockReset();
  resolutionMock.mockReset();
});

describe("a group card's badge", () => {
  it("is Resolved once every member's parent resolved", async () => {
    renderGroup(PAST, { "13": RESOLVED, "14": RESOLVED });

    await screen.findByRole("link", { name: /Devcon group/ }, { timeout: 4_000 });
    await waitFor(() => expect(badge()).toBe("Resolved"), { timeout: 4_000 });
  });

  it("is Trading while one member has not resolved and its close is ahead", async () => {
    renderGroup(FUTURE, { "13": RESOLVED });

    await screen.findByRole("link", { name: /Devcon group/ }, { timeout: 4_000 });
    await settled(["13", "14"]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(badge()).toBe("Trading");
  });

  it("is Status unknown when one member resolved and the other's read failed", async () => {
    renderGroup(PAST, { "13": RESOLVED, "14": new Error("HTTP request failed") });

    await screen.findByRole("link", { name: /Devcon group/ }, { timeout: 4_000 });
    await waitFor(() => expect(badge()).toBe("Status unknown"), { timeout: 4_000 });
  });

  it("is Closed when one member resolved and the other did not, with no pool liquid past the date", async () => {
    renderGroup(PAST, { "13": RESOLVED });

    await screen.findByRole("link", { name: /Devcon group/ }, { timeout: 4_000 });
    await settled(["13", "14"]);
    await waitFor(() => expect(badge()).toBe("Closed"), { timeout: 4_000 });
  });
});

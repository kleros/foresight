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

/** 2025-09-03, already past. */
const PAST = "1756900800";

/** Only the parent's INVALID slot pays. */
const INVALID: ParentResolution = {
  resolved: true,
  invalid: true,
  winningOutcomes: [],
  payoutNumerators: [0n, 0n, 0n, 1n],
  payoutDenominator: 1n,
};
/** Talk 0 of three won. */
const WON: ParentResolution = {
  resolved: true,
  invalid: false,
  winningOutcomes: [0],
  payoutNumerators: [1n, 0n, 0n, 0n],
  payoutDenominator: 1n,
};
const NAMES = ["Scaling with blobs", "Privacy pools", "Account abstraction today"];

const ROW = {
  ...sessionColumns,
  id: "11",
  parentMarket: `0x${"11".padStart(40, "0")}`,
  title: "Devcon talks",
  description: "Which talks make the main stage.",
  itemNamePlural: "Talks",
  outcomeCount: "3",
  keyword: "devcon talks",
  openingTime: PAST,
};

const queryName = (document: DocumentNode) =>
  document.definitions.find((d): d is OperationDefinitionNode => d.kind === "OperationDefinition")?.name?.value;

function renderHomepage(parent: ParentResolution) {
  resolutionMock.mockResolvedValue({ parent, children: {} });
  graphqlMock.mockImplementation(async (document, variables) => {
    if (queryName(document) !== "SessionWinners")
      return { SessionCounter: [{ count: 1 }], Session: [ROW], SessionGroup: [] };
    const indexes = (variables as { indexes: string[] }).indexes;
    return {
      Session: [
        {
          outcomes: NAMES.map((name) => name.toLowerCase()),
          children: indexes.map((index) => ({
            parentOutcomeIndex: index,
            parentOutcome: NAMES[Number(index)]!.toLowerCase(),
            displayName: NAMES[Number(index)],
          })),
        },
      ],
    };
  });
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SessionBrowser />
    </QueryClientProvider>,
  );
}

const card = () => screen.getByRole("link", { name: /Devcon talks/ });

beforeEach(() => {
  graphqlMock.mockReset();
  resolutionMock.mockReset();
});

describe("SessionBrowser A3 an Invalid card says Invalid", () => {
  it("says Invalid on the card of a session whose parent market resolved Invalid", async () => {
    renderHomepage(INVALID);

    await screen.findByRole("link", { name: /Devcon talks/ }, { timeout: 4_000 });
    await waitFor(() => expect(within(card()).getByText(/Invalid/)).toBeInTheDocument(), { timeout: 4_000 });
  });

  it("does not say Invalid on the card of a session whose parent resolved to a winner", async () => {
    renderHomepage(WON);

    await screen.findByRole("link", { name: /Devcon talks/ }, { timeout: 4_000 });
    await waitFor(() => expect(card()).toHaveTextContent("Scaling with blobs"), { timeout: 4_000 });
    expect(within(card()).queryByText(/Invalid/)).toBeNull();
  });
});

describe("SessionBrowser A6 no resolution date on an Invalid card", () => {
  it("shows no Resolution opens stat once the parent resolved Invalid, with the date past", async () => {
    renderHomepage(INVALID);

    await screen.findByRole("link", { name: /Devcon talks/ }, { timeout: 4_000 });
    await waitFor(() => expect(within(card()).getByText(/Invalid/)).toBeInTheDocument(), { timeout: 4_000 });
    expect(within(card()).queryByText(/Resolution opens/)).toBeNull();
    expect(within(card()).queryByText(/Countdown/)).toBeNull();
  });
});

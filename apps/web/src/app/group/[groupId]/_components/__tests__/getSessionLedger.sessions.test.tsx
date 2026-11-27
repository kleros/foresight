import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSessionLedger } from "@/features/sessions/api/getSessionLedger";

import { fetchGraphql } from "@/lib/graphql/batcher";

import { useMemberFigures } from "../useMemberFigures";
import { memberDetail, WAD } from "./support/groupPage";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/features/sessions/api/getSession", () => ({ useSession: vi.fn() }));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: "0x00000000000000000000000000000000000000c1" }) }));
vi.mock("@/features/trade-executor/api/getExecutor", () => ({
  useExecutor: () => ({ data: { deployed: "0x00000000000000000000000000000000000000c2" }, isError: false }),
}));
vi.mock("@/features/sessions/api/getSessionStats", () => ({
  useSessionStats: () => ({
    data: { traders: 0, volumeUnderlying: 0n, volumeOutcome: 0n, pools: [] },
    isError: false,
  }),
}));
vi.mock("@/app/market/[parentMarket]/_components/useRealisedPnl", () => ({
  useRealisedPortfolio: () => ({ data: undefined, isError: false }),
}));

const WALLET = "0x00000000000000000000000000000000000000c2" as Address;
const OTHER_WALLET = "0x00000000000000000000000000000000000000c3" as Address;

type Move = { token: string; amount: string; cost: string; transactionHash: string };

/** Answers the ledger read from `moves`, keyed by session id and then by lowercase account. */
function serve(moves: Record<string, Record<string, Move[]>> | "failing") {
  vi.mocked(fetchGraphql).mockImplementation((async (_: unknown, variables: { sessionId: string; account: string }) => {
    if (moves === "failing") throw new Error("Indexer unavailable");
    return { SessionMove: moves[variables.sessionId]?.[variables.account] ?? [], Redeem: [] };
  }) as typeof fetchGraphql);
}

const move = (token: string, amount: bigint, cost = 0n): Move => ({
  token,
  amount: amount.toString(),
  cost: cost.toString(),
  transactionHash: "0x01",
});

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe("a group member's ledger, read on its own session and trade wallet", () => {
  it.each([
    { name: "two sessions", first: ["51", WALLET], second: ["52", WALLET] },
    { name: "two trade wallets", first: ["51", WALLET], second: ["51", OTHER_WALLET] },
  ] as const)("keeps separate ledgers for $name sharing one query client", async ({ first, second }) => {
    serve({
      "51": { [WALLET]: [move("0xaa", 3n * WAD, 3n * WAD)], [OTHER_WALLET]: [move("0xbb", 7n * WAD, 7n * WAD)] },
      "52": { [WALLET]: [move("0xbb", 5n * WAD, 5n * WAD)] },
    });
    const { result } = renderHook(
      () => [useSessionLedger(first[0], first[1]).data, useSessionLedger(second[0], second[1]).data],
      { wrapper },
    );

    await waitFor(() => expect(result.current.every(Boolean)).toBe(true));
    expect(result.current[0]).toEqual({ splitCost: 3n * WAD, balances: { "0xaa": 3n * WAD } });
    expect(result.current[1]?.splitCost).not.toBe(3n * WAD);
    expect(result.current[1]?.balances["0xaa"]).toBeUndefined();
  });

  it("charges no cost where more collateral merged out than split in", async () => {
    serve({ "55": { [WALLET]: [move("0xaa", 2n * WAD, 3n * WAD), move("0xaa", -2n * WAD, -5n * WAD)] } });
    const { result } = renderHook(() => useSessionLedger("55", WALLET), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual({ splitCost: 0n, balances: { "0xaa": 0n } });
  });

  it("fails the visitor's figures when the ledger cannot be read, rather than showing none", async () => {
    serve("failing");
    const detail = memberDetail("53", 2);
    const { result } = renderHook(() => useMemberFigures(detail, { resolved: false }), { wrapper });

    await waitFor(() => expect(result.current.visitor).toBe("failed"));
  });

  it("shows the cost and positions of a wallet that only split and holds parent tokens", async () => {
    const detail = memberDetail("54", 2);
    serve({
      "54": {
        [WALLET]: detail.options.map((option, index) =>
          move(option.underlyingToken!, 10n * WAD, index === 0 ? 10n * WAD : 0n),
        ),
      },
    });
    const { result } = renderHook(() => useMemberFigures(detail, { resolved: false }), { wrapper });

    await waitFor(() => expect(typeof result.current.visitor).toBe("object"));
    expect(result.current.visitor).toEqual({ cost: 20n * WAD, positions: 20n * WAD, pnl: 0n, partial: false });
  });
});

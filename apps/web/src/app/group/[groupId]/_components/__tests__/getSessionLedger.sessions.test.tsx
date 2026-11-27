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
const visitor = vi.hoisted(() => ({
  address: undefined as string | undefined,
  executor: { data: undefined as { deployed: string | null } | undefined, isError: false },
}));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: visitor.address }) }));
vi.mock("@/features/trade-executor/api/getExecutor", () => ({ useExecutor: () => visitor.executor }));
vi.mock("@/features/sessions/api/getSessionStats", () => ({
  useSessionStats: () => ({
    data: { traders: 0, volumeUnderlying: 0n, volumeOutcome: 0n, pools: [] },
    isError: false,
  }),
}));
vi.mock("@/app/market/[parentMarket]/_components/useRealisedPnl", () => ({
  useRealisedPortfolio: () => ({ data: undefined, isError: false }),
}));

// mixed case, as a checksummed address arrives; the indexer stores accounts lowercase
const WALLET = "0x00000000000000000000000000000000000000C2" as Address;
const OTHER_WALLET = "0x00000000000000000000000000000000000000C3" as Address;
const wallet = WALLET.toLowerCase();
const otherWallet = OTHER_WALLET.toLowerCase();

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
  visitor.address = "0x00000000000000000000000000000000000000c1";
  visitor.executor = { data: { deployed: WALLET }, isError: false };
  vi.mocked(fetchGraphql).mockClear();
});

describe("a group member's ledger, read on its own session and trade wallet", () => {
  it.each([
    { name: "two sessions", first: ["51", WALLET], second: ["52", WALLET] },
    { name: "two trade wallets", first: ["51", WALLET], second: ["51", OTHER_WALLET] },
  ] as const)("keeps separate ledgers for $name sharing one query client", async ({ first, second }) => {
    serve({
      "51": { [wallet]: [move("0xaa", 3n * WAD, 3n * WAD)], [otherWallet]: [move("0xbb", 7n * WAD, 7n * WAD)] },
      "52": { [wallet]: [move("0xbb", 5n * WAD, 5n * WAD)] },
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
    serve({ "55": { [wallet]: [move("0xaa", 2n * WAD, 3n * WAD), move("0xaa", -2n * WAD, -5n * WAD)] } });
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
        [wallet]: detail.options.map((option, index) =>
          move(option.underlyingToken!, 10n * WAD, index === 0 ? 10n * WAD : 0n),
        ),
      },
    });
    const { result } = renderHook(() => useMemberFigures(detail, { resolved: false }), { wrapper });

    await waitFor(() => expect(typeof result.current.visitor).toBe("object"));
    expect(result.current.visitor).toEqual({ cost: 20n * WAD, positions: 20n * WAD, pnl: 0n, partial: false });
  });

  it.each([
    { name: "no connected account", address: undefined, executor: { data: { deployed: WALLET }, isError: false } },
    { name: "no trade wallet deployed", executor: { data: { deployed: null }, isError: false } },
  ])("shows no visitor figures and reads no ledger with $name", async ({ executor, ...rest }) => {
    if ("address" in rest) visitor.address = rest.address;
    visitor.executor = executor;
    serve({});
    const { result } = renderHook(() => useMemberFigures(memberDetail("56", 2), { resolved: false }), { wrapper });

    await waitFor(() => expect(result.current.visitor).toBe("none"));
    expect(fetchGraphql).not.toHaveBeenCalled();
  });

  it("fails the visitor's figures when the trade wallet cannot be read", async () => {
    visitor.executor = { data: undefined, isError: true };
    const { result } = renderHook(() => useMemberFigures(memberDetail("57", 2), { resolved: false }), { wrapper });

    await waitFor(() => expect(result.current.visitor).toBe("failed"));
  });
});

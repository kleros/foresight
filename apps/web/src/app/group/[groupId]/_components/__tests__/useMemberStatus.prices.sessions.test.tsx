import type { ReactNode } from "react";

import { gnosis } from "@foresight/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { zeroAddress, type Address } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { liquidityKeyPrefix, useParentPrices } from "@/features/liquidity/api/getLiquidityPools";
import type { LiquiditySession } from "@/features/liquidity/types";
import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";
import { decisionRows } from "@/features/sessions/utils/sessionGroup";

import { STALE_TIME } from "@/lib/query";

import { useMemberStatus } from "../useMemberStatus";

const rpc = vi.hoisted(() => ({ multicall: vi.fn(), readContract: vi.fn() }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: rpc }));
vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN_ID: 100,
}));

const WAD = 10n ** 18n;
const Q96 = 2n ** 96n;
const NOW = new Date("2026-11-02T12:00:00Z");
const at = (value: number): Address => `0x${value.toString(16).padStart(40, "0")}`;

function member(id: number) {
  const detail: SessionDetail = {
    ...groupSession(String(id), 2),
    parentMarket: at(id),
    deployer: at(999),
    description: null,
    iconUri: null,
    heroUri: null,
    question: "Which event?",
    itemName: "Event",
    itemNamePlural: "Events",
    metadataResolved: true,
    deployedChildCount: 2,
    setupComplete: true,
    collateralToken: gnosis.savingsXDaiAddress[100],
    collateralSymbol: "sDAI",
    invalidToken: at(id + 100),
    blocks: [],
  };
  const session: LiquiditySession = {
    chainId: 100,
    parentMarket: detail.parentMarket,
    collateral: gnosis.savingsXDaiAddress[100],
    parentInvalid: detail.invalidToken!,
    branches: detail.options.map((option) => ({
      childMarket: option.market,
      outcome: option.underlyingToken!,
      upToken: option.upToken!,
      downToken: option.downToken!,
      invalidToken: option.invalidToken!,
    })),
  };
  return {
    detail,
    session,
    sqrtPrices: [Q96 / 2n, Q96],
    pricesFailed: false,
    poolsFailed: false,
    unpooled: [] as number[],
  };
}

type Member = ReturnType<typeof member>;
type Call = { address: Address; functionName: string; args?: readonly unknown[] };

function serve(members: Member[]) {
  const pricePools = members.flatMap((each) =>
    each.session.branches.map((branch, index) => ({
      member: each,
      branch,
      index,
      address: at(Number(each.detail.id) * 1000 + index),
    })),
  );
  rpc.readContract.mockImplementation(async (call: Call) => {
    if (call.functionName === "getSession") {
      const each = members.find((candidate) => candidate.detail.id === String(call.args![0]))!;
      return {
        parentMarket: each.session.parentMarket,
        childMarkets: each.detail.options.map((option) => option.market),
      };
    }
    if (call.functionName === "conditionalTokens") return at(800);
    throw new Error(`Unexpected read: ${call.functionName}`);
  });
  rpc.multicall.mockImplementation(async ({ contracts }: { contracts: Call[] }) =>
    contracts.map((call) => {
      const parent = members.find((each) => each.session.parentMarket === call.address);
      const child = pricePools.find((each) => each.branch.childMarket === call.address);
      if (parent?.poolsFailed && contracts.some((each) => each.functionName === "wrappedOutcome")) {
        throw new Error("Liquidity RPC unavailable");
      }
      if (call.functionName === "numOutcomes") return 2n;
      if (call.functionName === "wrappedOutcome") {
        const tokens = parent
          ? [...parent.session.branches.map((branch) => branch.outcome), parent.session.parentInvalid]
          : [child!.branch.downToken, child!.branch.upToken, child!.branch.invalidToken];
        return [tokens[Number(call.args![0])], "0x"];
      }
      if (call.functionName === "parentWrappedOutcome") return [child!.branch.outcome, "0x"];
      if (call.functionName === "poolByPair") {
        const pool = pricePools.find(
          (each) => each.branch.outcome === call.args![0] && each.member.session.collateral === call.args![1],
        );
        if (pool?.member.pricesFailed) throw new Error("Parent price RPC unavailable");
        if (pool && pool.member.unpooled.includes(pool.index)) return zeroAddress;
        return pool?.address ?? zeroAddress;
      }
      const pool = pricePools.find((each) => each.address === call.address);
      if (call.functionName === "globalState") return [pool!.member.sqrtPrices[pool!.index], 0, 0, 0, 0, 0, true];
      if (call.functionName === "liquidity") return WAD;
      if (call.functionName === "tickSpacing") return 60;
      if (call.functionName === "templateId") return 2n;
      if (call.functionName === "conditionId") return `0x${"00".repeat(32)}`;
      if (call.functionName === "realityProxy") return at(700);
      if (
        call.functionName === "lowerBound" ||
        call.functionName === "payoutDenominator" ||
        call.functionName === "payoutNumerators"
      )
        return 0n;
      if (call.functionName === "upperBound") return 100n * WAD;
      throw new Error(`Unexpected multicall: ${call.functionName}`);
    }),
  );
}

const clients: QueryClient[] = [];
function provider() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  vi.useRealTimers();
});

describe("group member decision-price freshness", () => {
  it("updates parent prices on an open page after the live refresh interval", async () => {
    const each = member(1);
    serve([each]);
    const { result } = renderHook(() => useParentPrices(each.session), provider());
    await advance(1);
    expect(result.current.data).toEqual([
      { priceWad: WAD / 4n, liquidity: WAD },
      { priceWad: WAD, liquidity: WAD },
    ]);

    each.sqrtPrices = [Q96 * 2n, Q96 / 2n];
    await advance(STALE_TIME.live + 1);

    expect(result.current.data).toEqual([
      { priceWad: 4n * WAD, liquidity: WAD },
      { priceWad: WAD / 4n, liquidity: WAD },
    ]);
  });

  it("removes cached prices and the old leader when a refresh fails, then recovers on the next refresh", async () => {
    const each = member(1);
    serve([each]);
    const { result } = renderHook(() => useMemberStatus(each.detail, NOW), provider());
    await advance(1);
    await advance(1);
    const rows = () => decisionRows([{ session: each.detail, ...result.current }]);
    expect(result.current.resolution.parent).toEqual({ resolved: false });
    expect(rows().map((row) => row.outcomeIndex)).toEqual([1, 0]);
    expect(rows()[0]?.leading).toBe(true);

    each.pricesFailed = true;
    await advance(STALE_TIME.live + 1);

    expect(result.current.pricesFailed).toBe(true);
    expect(result.current.prices).toBeUndefined();
    expect(rows().every((row) => row.price === null && !row.leading)).toBe(true);

    each.pricesFailed = false;
    each.sqrtPrices = [Q96 * 2n, Q96 / 2n];
    await advance(STALE_TIME.live + 1);

    expect(result.current.pricesFailed).toBe(false);
    expect(rows().map((row) => row.outcomeIndex)).toEqual([0, 1]);
    expect(rows()[0]).toMatchObject({ price: 4, leading: true });
  });

  it("keeps each parent's prices separate when two sessions share the query client", async () => {
    const first = member(1);
    const second = member(2);
    second.sqrtPrices = [Q96 * 2n, Q96 / 2n];
    serve([first, second]);
    const { result } = renderHook(
      () => ({ first: useParentPrices(first.session), second: useParentPrices(second.session) }),
      provider(),
    );
    await advance(1);
    expect(result.current.first.data).toEqual([
      { priceWad: WAD / 4n, liquidity: WAD },
      { priceWad: WAD, liquidity: WAD },
    ]);
    expect(result.current.second.data).toEqual([
      { priceWad: 4n * WAD, liquidity: WAD },
      { priceWad: WAD / 4n, liquidity: WAD },
    ]);

    second.pricesFailed = true;
    first.sqrtPrices = [Q96, Q96 / 2n];
    await advance(STALE_TIME.live + 1);

    expect(result.current.first.isError).toBe(false);
    expect(result.current.first.data?.[0]?.priceWad).toBe(WAD);
    expect(result.current.second.isError).toBe(true);
  });

  it("keeps each priced outcome on its own index where an earlier outcome has no pool", async () => {
    const each = member(1);
    each.unpooled = [0];
    serve([each]);
    const { result } = renderHook(() => useMemberStatus(each.detail, NOW), provider());
    await advance(1);
    await advance(1);

    expect(result.current.prices).toEqual([{ outcomeIndex: 1, price: 1, liquidity: WAD }]);
    const rows = decisionRows([{ session: each.detail, ...result.current }]);
    expect(rows.map((row) => [row.outcomeIndex, row.price, row.leading, row.illiquid])).toEqual([
      [1, 1, true, false],
      [0, null, false, true],
    ]);
  });

  it("reports an initial parent-price failure without inventing prices or a leader", async () => {
    const each = member(1);
    each.pricesFailed = true;
    serve([each]);
    const { result } = renderHook(() => useMemberStatus(each.detail, NOW), provider());
    await advance(1);
    await advance(1);

    expect(result.current.status).toBe("trading");
    expect(result.current.pricesFailed).toBe(true);
    expect(result.current.prices).toBeUndefined();
    const rows = decisionRows([{ session: each.detail, ...result.current }]);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.price === null && !row.leading)).toBe(true);
  });

  it("marks a cached liquidity read as unknown after close when its recheck fails", async () => {
    const each = member(1);
    each.detail.closesAt = new Date(NOW.getTime() - 1000);
    serve([each]);
    const { client, wrapper } = provider();
    const { result } = renderHook(() => useMemberStatus(each.detail, NOW), { wrapper });
    await advance(1);
    await advance(1);
    expect(result.current.status).toBe("closed");
    expect(result.current.prices).toHaveLength(2);

    each.poolsFailed = true;
    await act(() => client.invalidateQueries({ queryKey: liquidityKeyPrefix }));
    await advance(1);

    expect(result.current.resolution.parent).toEqual({ resolved: false });
    expect(result.current.status).toBe("unknown");
    expect(result.current.pricesFailed).toBe(true);
    expect(result.current.prices).toBeUndefined();
  });

  it("updates a trading member to closed when liquidity disappears during one minute", async () => {
    const each = member(1);
    each.detail.closesAt = new Date(NOW.getTime() - 1000);
    serve([each]);
    const original = rpc.multicall.getMockImplementation()!;
    let live = true;
    rpc.multicall.mockImplementation(async (request: { contracts: Call[] }) => {
      const { contracts } = request;
      if (
        contracts[0]?.functionName === "poolByPair" &&
        contracts[0]?.args?.[0] === each.session.branches[0]!.upToken
      ) {
        return contracts.map((call) =>
          live && call.args?.[0] === each.session.branches[0]!.upToken ? at(9000) : zeroAddress,
        );
      }
      if (contracts[0]?.address === at(9000)) return [[Q96, 0, 0, 0, 0, 0, true], WAD, 60];
      return original(request);
    });
    const { result } = renderHook(() => useMemberStatus(each.detail, NOW), provider());
    await advance(1);
    await advance(1);
    expect(result.current.status).toBe("trading");

    live = false;
    await advance(60_001);

    expect(result.current.status).toBe("closed");
  });

  it("recovers decision prices one minute after the initial liquidity read fails", async () => {
    const each = member(1);
    each.poolsFailed = true;
    serve([each]);
    const { result } = renderHook(() => useMemberStatus(each.detail, NOW), provider());
    await advance(1);
    await advance(1);
    expect(result.current.pricesFailed).toBe(true);

    each.poolsFailed = false;
    await advance(60_001);
    await advance(1);

    expect(result.current.pricesFailed).toBe(false);
    expect(result.current.prices).toHaveLength(2);
  });
});

import { useEffect } from "react";

import { act, render } from "@testing-library/react";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useIndexerBehind } from "@/features/sessions/api/getIndexerLag";
import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import type { SessionChartData, SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { GroupPage } from "../GroupPage";
import type { MemberRead, ReportRead } from "../MemberEvents";

const charts = vi.hoisted((): SessionChartData[] => []);
const world = vi.hoisted((): { reads: Map<string, MemberRead>; group?: SessionGroup } => ({ reads: new Map() }));

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: undefined }) }));
vi.mock("@/features/sessions/api/getSessionGroup", () => ({
  useSessionGroup: () => ({ data: world.group, isError: false }),
}));
vi.mock("@/features/sessions/api/getIndexerLag", () => ({ useIndexerBehind: vi.fn(() => false) }));
vi.mock("../GroupHeader", () => ({ GroupHeader: () => null, YourTrades: () => null }));
vi.mock("../GroupRedeemPopup", () => ({ GroupRedeemPopup: () => null }));
vi.mock("../GroupPredictCard", () => ({ GroupPredictCard: () => null }));
vi.mock("../GroupTradeHistory", () => ({ GroupTradeHistory: () => null }));
vi.mock("../GroupAdvanced", () => ({ GroupAdvanced: () => null }));
vi.mock("@/app/market/[parentMarket]/_components/ParticipateSection", () => ({ ParticipateSection: () => null }));
vi.mock("@/features/predict/components/GroupEstimateCsv", () => ({ GroupEstimateCsv: () => null }));
vi.mock("../MemberEvents", () => ({
  MemberEvents: ({ member, onRead }: { member: { id: string }; onRead: ReportRead }) => {
    useEffect(() => {
      const read = world.reads.get(member.id);
      if (read) onRead(member.id, read);
    });
    return null;
  },
}));
vi.mock("@/features/sessions/components/SessionChart", () => ({
  SessionChart: ({ data }: { data: SessionChartData }) => {
    charts.push(data);
    return null;
  },
}));

const OPENED = new Date("2026-11-01T00:00:00Z");

function detailOf(id: string): SessionDetail {
  const base = groupSession(id, 2, { openedAt: OPENED, closesAt: new Date("2027-01-01T00:00:00Z") });
  return {
    ...base,
    parentMarket: `0x${id.padStart(40, "a")}` as Address,
    deployer: `0x${"5".repeat(40)}` as Address,
    description: null,
    iconUri: null,
    heroUri: null,
    question: `Question ${id}`,
    itemName: "Event",
    itemNamePlural: "Events",
    metadataResolved: true,
    deployedChildCount: 2,
    setupComplete: true,
    collateralToken: null,
    collateralSymbol: "sDAI",
    invalidToken: null,
    blocks: [],
  } satisfies SessionDetail;
}

const chartOf = (detail: SessionDetail): SessionChartData =>
  detail.options.map((option) => ({ option, points: [{ timestamp: 1_788_000_000, value: 50 }] }));

function readOf(detail: SessionDetail, chart: SessionChartData, volume: bigint): MemberRead {
  return {
    detail,
    failed: false,
    status: "trading",
    chart,
    chartFailed: false,
    figures: { session: detail, symbol: "sDAI", market: { volume, notional: volume }, visitor: "none" },
    marketEstimates: {},
    marketUnknown: false,
    hasLiquidity: true,
    parentInvalid: false,
  };
}

const group: SessionGroup = {
  id: "0xgroup",
  title: "Devcon",
  members: ["1", "2"].map((id) => ({ id, parentMarket: `0x${id.padStart(40, "a")}` as Address })),
};

beforeEach(() => {
  charts.length = 0;
  world.reads = new Map(
    ["1", "2"].map((id) => {
      const detail = detailOf(id);
      return [id, readOf(detail, chartOf(detail), 0n)];
    }),
  );
  world.group = group;
  vi.mocked(useIndexerBehind).mockReturnValue(false);
});

describe("The group chart's data", () => {
  it("keeps one identity through a page render that changes nothing it charts", async () => {
    const { rerender } = render(<GroupPage groupId="0xgroup" />);
    await vi.waitFor(() => expect(charts.length).toBeGreaterThan(0));
    const first = charts.at(-1);

    vi.mocked(useIndexerBehind).mockReturnValue(true);
    rerender(<GroupPage groupId="0xgroup" />);

    expect(charts.at(-1)).toBe(first);
  });

  it("keeps one identity when only a member's volume changes", async () => {
    const { rerender } = render(<GroupPage groupId="0xgroup" />);
    await vi.waitFor(() => expect(charts.length).toBeGreaterThan(0));
    const first = charts.at(-1);

    const one = world.reads.get("1")!;
    world.reads.set("1", readOf(one.detail!, one.chart!, 10n ** 18n));
    await act(async () => rerender(<GroupPage groupId="0xgroup" />));

    expect(charts.at(-1)).toBe(first);
  });

  it("keeps one identity when a member's session is read again unchanged", async () => {
    const { rerender } = render(<GroupPage groupId="0xgroup" />);
    await vi.waitFor(() => expect(charts.length).toBeGreaterThan(0));
    const first = charts.at(-1);

    const one = world.reads.get("1")!;
    world.reads.set("1", { ...one, detail: { ...detailOf("1"), options: one.detail!.options } });
    await act(async () => rerender(<GroupPage groupId="0xgroup" />));

    expect(charts.at(-1)).toBe(first);
  });
});

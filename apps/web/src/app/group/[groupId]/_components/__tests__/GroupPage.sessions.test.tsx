import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAddress, type Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionMarkets } from "@/features/liquidity/api/getLiquidityPools";
import type { LiquiditySession } from "@/features/liquidity/types";
import type { SessionResolutionRead } from "@/features/resolution/api/useSessionResolution";
import type { SessionGroup } from "@/features/sessions/api/getSessionGroup";
import type { SessionDetail } from "@/features/sessions/types";

import {
  chartOf,
  holding,
  memberDetail,
  NOW,
  price,
  renderGroup,
  rowsIn,
  block,
  shuffledOptions,
  stats,
  WAD,
} from "./support/groupPage";
import { world, type MemberWorld } from "./support/world";

/**
 * The group page of issue 2026-11-26-foresight-session-groups-2-group-page, with each member's reads mocked at its
 * hook: A1 totals in sDAI, A2 rows per session, A3 per-session blocks, A4 each member's chart window, and a member
 * whose pools cannot be read.
 */

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/features/sessions/api/getSessionGroup", async () => {
  const { world } = await import("./support/world");
  return {
    useSessionGroup: () =>
      world.group === "failed" ? { data: undefined, isError: true } : { data: world.group, isError: false },
  };
});
vi.mock("@/features/sessions/api/getSession", async () => {
  const { memberOf } = await import("./support/world");
  return {
    useSession: (parentMarket: string) => {
      const member = memberOf(parentMarket);
      return {
        data: member?.sessionRead ? undefined : (member?.detail ?? null),
        isError: member?.sessionRead === "failed",
      };
    },
  };
});
vi.mock("@/features/sessions/api/getSessionStats", async () => {
  const { world } = await import("./support/world");
  return {
    useSessionStats: (id: string) => {
      const read = world.members.find((member) => member.detail.id === id)?.stats;
      return read === "failed" ? { data: undefined, isError: true } : { data: read, isError: false };
    },
  };
});
vi.mock("@/features/sessions/api/getSessionChart", async () => {
  const { world } = await import("./support/world");
  return {
    useSessionChart: (detail: SessionDetail) => ({
      data: world.members.find((member) => member.detail.id === detail.id)?.chart,
      isError: false,
    }),
  };
});
vi.mock("@/features/sessions/components/SessionChart", () => ({
  SessionChart: ({ startTime, endTime }: { startTime: number; endTime: number | null }) => (
    <div data-testid="session-chart" data-start={startTime} data-end={endTime ?? "now"} />
  ),
}));
vi.mock("@/features/resolution/api/useSessionResolution", async (importOriginal) => {
  const { world } = await import("./support/world");
  return {
    ...(await importOriginal<typeof import("@/features/resolution/api/useSessionResolution")>()),
    useSessionResolution: (read: SessionResolutionRead | undefined) => {
      const member = world.members.find((each) => read && each.detail.id === String(read.sessionId));
      return { parent: member?.parent ?? { resolved: false }, children: {}, recheckParent: undefined };
    },
  };
});
vi.mock("@/features/liquidity/api/getLiquidityPools", async (importOriginal) => {
  const { memberOf, poolsOf } = await import("./support/world");
  return {
    ...(await importOriginal<typeof import("@/features/liquidity/api/getLiquidityPools")>()),
    useLiquidityPools: (markets: SessionMarkets | undefined) => {
      const member = markets && memberOf(markets.parentMarket);
      if (!member) return { data: undefined, isError: false };
      return member.pools === "failed" ? { data: undefined, isError: true } : { data: poolsOf(member), isError: false };
    },
    useParentPrices: (session: LiquiditySession | undefined) => ({
      data: session && memberOf(session.parentMarket)?.prices,
      isError: Boolean(session && memberOf(session.parentMarket)?.pricesFailed),
    }),
  };
});
vi.mock("wagmi", () => ({ useAccount: () => ({ address: "0x00000000000000000000000000000000000000c1" }) }));
vi.mock("@/features/trade-executor/api/getExecutor", () => ({
  useExecutor: () => ({ data: { deployed: "0x00000000000000000000000000000000000000c2" }, isError: false }),
}));
vi.mock("@/features/sessions/api/getSessionLedger", async () => {
  const { world } = await import("./support/world");
  return {
    useSessionLedger: (id: string) => {
      const read = world.members.find((member) => member.detail.id === id)?.ledger ?? { splitCost: 0n, balances: {} };
      return typeof read === "object"
        ? { data: read, isError: false }
        : { data: undefined, isError: read === "failed" };
    },
  };
});
vi.mock("@/app/market/[parentMarket]/_components/useRealisedPnl", () => ({
  useRealisedPortfolio: () => ({ data: undefined, isError: false }),
}));
vi.mock("@/config/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/contracts")>()),
  sessionFactoryAddress: () => "0x5f00000000000000000000000000000000000000",
}));

const HOUR = 3600;

function holds(members: MemberWorld[], title = "Devcon 8 events") {
  world.members = members;
  world.group = {
    id: "0xffff-devcon-8",
    title,
    members: members.map(({ detail }) => ({
      sessionId: detail.id,
      parentMarket: detail.parentMarket,
      name: detail.name,
      outcomeCount: detail.outcomeCount,
    })),
  };
}

/** Every outcome of a member at the same price and liquidity. */
const flat = (count: number, value: number, liquidity = WAD) =>
  Array.from({ length: count }, () => price(value, liquidity));

const stat = (label: string) => {
  const totals = screen.getByRole("group", { name: "Group totals" });
  const line = within(totals).getByText(`${label}:`).parentElement!;
  return line.textContent!.replace(`${label}:`, "");
};

beforeEach(() => {
  world.group = null;
  world.members = [];
});

describe("the group totals, each member converted to sDAI at its own outcome count", () => {
  /** Every member of a 5 / 10 / 4 group holds the same underlying per figure; each figure a different amount. */
  const fiveTenFour = () =>
    holds(
      [
        ["31", 5],
        ["32", 10],
        ["33", 4],
      ].map(([id, count]) => {
        const detail = memberDetail(String(id), Number(count));
        return { detail, stats: stats(100n * WAD, 200n * WAD), ledger: holding(detail, 300n * WAD, 250n * WAD) };
      }),
    );

  it("shows 55 sDAI for 100 underlying per session in a 5 / 10 / 4 group", async () => {
    fiveTenFour();
    renderGroup();

    await waitFor(() => expect(stat("Volume")).toBe("~55 sDAI"));
  });

  it("converts each figure on its own: 100 / 5 + 100 / 10 + 100 / 4 of every amount", async () => {
    fiveTenFour();
    renderGroup();

    await waitFor(() => expect(stat("Volume")).toBe("~55 sDAI"));
    expect(stat("Notional volume")).toBe("~110 sDAI");
    expect(stat("Your cost")).toBe("~165 sDAI");
    expect(stat("Your positions")).toBe("~137.5 sDAI");
    expect(stat("Your P&L")).toBe("−27.5 sDAI");
  });

  it("keeps a sub-cent amount until the sum, not cut before the conversion", async () => {
    holds([{ detail: memberDetail("34", 1), stats: stats((199n * WAD) / 10_000n) }]);
    renderGroup();

    await waitFor(() => expect(stat("Volume")).toBe("~0.02 sDAI"));
  });

  it("leaves the visitor's totals out where they hold nothing in any member", async () => {
    holds([{ detail: memberDetail("35", 3), stats: stats(WAD) }]);
    renderGroup();

    await waitFor(() => expect(stat("Volume")).toBe("~0.33 sDAI"));
    expect(screen.queryByText("Your P&L:")).toBeNull();
  });

  it("shows no total that needs a member whose figures could not be read", async () => {
    holds([
      { detail: memberDetail("36", 2), stats: stats(WAD) },
      { detail: memberDetail("37", 2), stats: "failed" },
    ]);
    renderGroup();

    await waitFor(() => expect(stat("Volume")).toBe("-"));
    expect(screen.getByText(/Could not read every session/)).toBeInTheDocument();
  });

  it.each(["loading", "failed"] as const)("withholds every total while a member session is %s", async (sessionRead) => {
    const member36 = memberDetail("36", 2);
    holds([
      { detail: member36, stats: stats(20n * WAD), ledger: holding(member36, 8n * WAD, 9n * WAD) },
      { detail: memberDetail("37", 2), sessionRead },
    ]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 36")).toHaveLength(2));
    for (const label of ["Volume", "Notional volume", "Your cost", "Your positions", "Your P&L"]) {
      expect(stat(label)).toBe(sessionRead === "loading" ? "" : "-");
    }
    if (sessionRead === "failed") {
      expect(screen.getByText(/Could not read every session/)).toBeInTheDocument();
    } else {
      expect(screen.queryByText(/Could not read every session/)).toBeNull();
    }
  });

  it("withholds every total and says so where the indexer holds no session for a listed member", async () => {
    const member36 = memberDetail("36", 2);
    holds([{ detail: member36, stats: stats(20n * WAD), ledger: holding(member36, 8n * WAD, 9n * WAD) }]);
    const group = world.group as SessionGroup;
    group.members.push({
      sessionId: "99",
      parentMarket: memberDetail("99", 2).parentMarket,
      name: "Session 99",
      outcomeCount: 2,
    });
    renderGroup();

    await waitFor(() => expect(screen.getByText("Could not load Session 99. Reload in a moment.")).toBeInTheDocument());
    expect(rowsIn("Session 36")).toHaveLength(2);
    for (const label of ["Volume", "Notional volume", "Your cost", "Your positions", "Your P&L"]) {
      expect(stat(label)).toBe("-");
    }
    expect(screen.getByText(/Could not read every session/)).toBeInTheDocument();
  });

  it.each([
    { indexed: "lowercase", detail: "checksummed" },
    { indexed: "checksummed", detail: "lowercase" },
  ] as const)(
    "totals a member whose indexed parent market is $indexed and whose session detail is $detail",
    async (casing) => {
      const checksummed = getAddress("0x6d7b44c1904f261538d8bf36e27909c2ab420b2c");
      expect(checksummed).not.toBe(checksummed.toLowerCase());
      const cased = (form: "lowercase" | "checksummed") =>
        form === "lowercase" ? (checksummed.toLowerCase() as Address) : checksummed;
      const detail = memberDetail("81", 2, { parentMarket: cased(casing.detail) });
      holds([{ detail, stats: stats(20n * WAD), ledger: holding(detail, 8n * WAD, 9n * WAD) }]);
      const group = world.group as SessionGroup;
      group.members = group.members.map((member) => ({ ...member, parentMarket: cased(casing.indexed) }));
      renderGroup();

      await waitFor(() => expect(stat("Volume")).toBe("~10 sDAI"));
      expect(stat("Your cost")).toBe("~4 sDAI");
      expect(stat("Your positions")).toBe("~4.5 sDAI");
      expect(stat("Your P&L")).toBe("+0.5 sDAI");
    },
  );

  it("withholds the visitor totals when one member's ledger cannot be read", async () => {
    const member36 = memberDetail("36", 2);
    holds([
      { detail: member36, stats: stats(20n * WAD), ledger: holding(member36, 8n * WAD, 9n * WAD) },
      { detail: memberDetail("37", 2), stats: stats(4n * WAD), ledger: "failed" },
    ]);
    renderGroup();

    await waitFor(() => expect(stat("Volume")).toBe("~12 sDAI"));
    for (const label of ["Your cost", "Your positions", "Your P&L"]) expect(stat(label)).toBe("-");
    expect(screen.getByText(/Could not read every session/)).toBeInTheDocument();
  });

  it("discloses positions excluded from the visitor totals", async () => {
    const detail = memberDetail("38", 2);
    // the second event's UP token has no pool to price it, so that event's cost and value are left out
    const partial = holding(detail, 16n * WAD, 9n * WAD);
    partial.balances[detail.options[1]!.upToken!.toLowerCase()] = WAD;
    holds([{ detail, stats: stats(WAD), ledger: partial }]);
    renderGroup();

    await waitFor(() => expect(stat("Your P&L")).toBe("+0.5 sDAI"));
    expect(screen.getByText("Excludes positions whose P&L could not be worked out.")).toBeInTheDocument();
  });
});

describe("each row carries its own session and outcome index", () => {
  it("names its session on every row", async () => {
    holds([
      { detail: memberDetail("41", 3), prices: flat(3, 1 / 3) },
      { detail: memberDetail("42", 2), prices: flat(2, 1 / 2) },
    ]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 41")).toHaveLength(3));
    for (const [name, count] of [
      ["Session 41", 3],
      ["Session 42", 2],
    ] as const) {
      expect(rowsIn(name)).toHaveLength(count);
      for (const row of rowsIn(name)) expect(within(row).getByText(name)).toBeInTheDocument();
    }
  });

  it("joins each event to its own price where its place in the list is not its outcome index", async () => {
    holds([
      {
        detail: memberDetail("43", 3, {}, shuffledOptions("43", [2, 0, 1])),
        prices: [price(0.2), price(0.5), price(0.3)],
      },
    ]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 43")).toHaveLength(3));
    const [first, second, third] = rowsIn("Session 43");
    expect(within(first!).getByText("Event 43.1")).toBeInTheDocument();
    expect(within(first!).getByText("0.5 sDAI")).toBeInTheDocument();
    expect(within(first!).getByText("Leading in this session")).toBeInTheDocument();
    expect(within(second!).getByText("Event 43.2")).toBeInTheDocument();
    expect(within(second!).getByText("0.3 sDAI")).toBeInTheDocument();
    expect(within(third!).getByText("Event 43.0")).toBeInTheDocument();
    expect(within(third!).getByText("0.2 sDAI")).toBeInTheDocument();
  });

  it("shows an INVALID member's rows as Invalid and leaves the two open members' rows without a result", async () => {
    holds([
      { detail: memberDetail("44", 3), prices: flat(3, 1 / 3) },
      {
        detail: memberDetail("45", 2),
        prices: flat(2, 1 / 2),
        parent: {
          resolved: true,
          invalid: true,
          winningOutcomes: [],
          payoutNumerators: [0n, 0n, 1n],
          payoutDenominator: 1n,
        },
      },
      { detail: memberDetail("46", 4), prices: flat(4, 1 / 4) },
    ]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 45")).toHaveLength(2));
    for (const row of rowsIn("Session 45")) expect(within(row).getByText("Invalid")).toBeInTheDocument();
    for (const row of [...rowsIn("Session 44"), ...rowsIn("Session 46")]) {
      expect(within(row).queryByText("Invalid")).toBeNull();
      expect(within(row).queryByText("Not selected")).toBeNull();
    }
  });

  it("shows a resolved member's own results, its winner's index selecting nothing in another member", async () => {
    holds([
      { detail: memberDetail("47", 3), prices: flat(3, 1 / 3) },
      {
        detail: memberDetail("48", 2),
        prices: flat(2, 1 / 2),
        parent: {
          resolved: true,
          invalid: false,
          winningOutcomes: [1],
          payoutNumerators: [0n, 1n, 0n],
          payoutDenominator: 1n,
        },
      },
    ]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 48")).toHaveLength(2));
    const row = (name: string, event: string) => rowsIn(name).find((each) => within(each).queryByText(event) !== null)!;
    expect(within(row("Session 48", "Event 48.0")).getByText("Not selected")).toBeInTheDocument();
    expect(within(row("Session 48", "Event 48.1")).queryByText("Not selected")).toBeNull();
    for (const each of rowsIn("Session 47")) expect(within(each).queryByText("Not selected")).toBeNull();
  });
});

describe("decision prices shown per session", () => {
  /** 27 events at 0.030 to 0.035 and 24 at 0.040 to 0.045, each session's order scrambled. */
  const small = Array.from({ length: 27 }, (_, index) => price(0.03 + ((index * 7) % 27) * 0.0002));
  const large = Array.from({ length: 24 }, (_, index) => price(0.04 + ((index * 5) % 24) * 0.0002));
  const byPrice = (prices: ReturnType<typeof price>[], id: string) =>
    prices
      .map((each, outcomeIndex) => ({ outcomeIndex, value: Number(each.priceWad) }))
      .sort((a, b) => b.value - a.value)
      .map(({ outcomeIndex }) => `Event ${id}.${outcomeIndex}`);
  const shownOrder = (name: string) => rowsIn(name).map((row) => within(row).getByText(/^Event \d+\.\d+$/).textContent);

  beforeEach(() => {
    holds([
      { detail: memberDetail("13", 27, { name: "Sun 1 – Tue 3 Nov" }), prices: small },
      { detail: memberDetail("14", 24, { name: "Wed 4 Nov" }), prices: large },
    ]);
  });

  it("gives each session its own block under a divider with its name and event count", async () => {
    renderGroup();

    await waitFor(() => expect(rowsIn("Sun 1 – Tue 3 Nov")).toHaveLength(27));
    expect(within(block("Sun 1 – Tue 3 Nov")).getByRole("heading", { name: "Sun 1 – Tue 3 Nov" })).toBeInTheDocument();
    expect(within(block("Sun 1 – Tue 3 Nov")).getByText("27 events")).toBeInTheDocument();
    expect(within(block("Wed 4 Nov")).getByText("24 events")).toBeInTheDocument();
    expect(rowsIn("Wed 4 Nov")).toHaveLength(24);
  });

  it("ranks each block and picks its leader from its own prices, though every 24-event price is higher", async () => {
    renderGroup();

    await waitFor(() => expect(rowsIn("Sun 1 – Tue 3 Nov")).toHaveLength(27));
    expect(shownOrder("Sun 1 – Tue 3 Nov")).toEqual(byPrice(small, "13"));
    expect(shownOrder("Wed 4 Nov")).toEqual(byPrice(large, "14"));
    const leaders = screen.getAllByText("Leading in this session").map((chip) => chip.closest("li")!);
    expect(leaders).toHaveLength(2);
    expect(within(leaders[0]!).getByText(byPrice(small, "13")[0]!)).toBeInTheDocument();
    expect(within(leaders[1]!).getByText(byPrice(large, "14")[0]!)).toBeInTheDocument();
  });

  it("shows prices in sDAI and never as a probability", async () => {
    renderGroup();

    await waitFor(() => expect(rowsIn("Wed 4 Nov")).toHaveLength(24));
    expect(within(rowsIn("Wed 4 Nov")[0]!).getByText(/^0\.04\d* sDAI$/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/%|probab|chance/i);
  });

  it("marks no leader when a session's highest displayed prices tie", async () => {
    holds([
      { detail: memberDetail("13", 3), prices: [price(0.4), price(0.4), price(0.2)] },
      { detail: memberDetail("14", 2), prices: [price(0.6), price(0.4)] },
    ]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 13")).toHaveLength(3));
    expect(within(block("Session 13")).queryByText("Leading in this session")).toBeNull();
    expect(within(block("Session 14")).getByText("Leading in this session")).toBeInTheDocument();
  });

  it("marks no leader when the highest prices differ only past the places shown", async () => {
    holds([{ detail: memberDetail("13", 3), prices: [price(0.03701), price(0.03704), price(0.02)] }]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 13")).toHaveLength(3));
    expect(shownOrder("Session 13")).toEqual(["Event 13.0", "Event 13.1", "Event 13.2"]);
    const [first, second] = rowsIn("Session 13");
    expect(within(first!).getByText("0.037 sDAI")).toBeInTheDocument();
    expect(within(second!).getByText("0.037 sDAI")).toBeInTheDocument();
    expect(within(block("Session 13")).queryByText("Leading in this session")).toBeNull();
  });

  it("warns when a member's decision prices fail even though liquidity was read", async () => {
    holds([{ detail: memberDetail("13", 2), pools: "live", pricesFailed: true }]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 13")).toHaveLength(2));
    expect(within(block("Session 13")).getByText(/Could not read this session's decision prices/)).toBeInTheDocument();
    expect(within(block("Session 13")).queryByText("Leading in this session")).toBeNull();
    for (const row of rowsIn("Session 13")) expect(within(row).getByText("-")).toBeInTheDocument();
  });
});

describe("rows with no liquidity or in a session that is not trading are flagged", () => {
  it("flags the zero-liquidity row of a trading session, and no other row there", async () => {
    holds([{ detail: memberDetail("51", 3), prices: [price(0.5), price(0.3, 0n), price(0.2, 5n)] }]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 51")).toHaveLength(3));
    const [first, second, third] = rowsIn("Session 51");
    expect(within(first!).queryByText(/No liquidity|Not trading/)).toBeNull();
    expect(within(second!).getByText("No liquidity")).toBeInTheDocument();
    expect(within(third!).queryByText(/No liquidity|Not trading/)).toBeNull();
  });

  it("flags every row of a closed, a resolved and a not-yet-set-up member as not trading", async () => {
    const past = { closesAt: new Date((NOW - HOUR) * 1000) };
    holds([
      { detail: memberDetail("52", 2, past), pools: "empty", prices: flat(2, 0.5) },
      {
        detail: memberDetail("53", 2),
        prices: flat(2, 0.5),
        parent: {
          resolved: true,
          invalid: false,
          winningOutcomes: [0],
          payoutNumerators: [1n, 0n, 0n],
          payoutDenominator: 1n,
        },
      },
      { detail: memberDetail("54", 2, { setupComplete: false, deployedChildCount: 1 }) },
      { detail: memberDetail("55", 2), prices: flat(2, 0.5) },
    ]);
    renderGroup();

    await waitFor(() => expect(rowsIn("Session 55")).toHaveLength(2));
    for (const name of ["Session 52", "Session 53", "Session 54"]) {
      for (const row of rowsIn(name)) expect(within(row).getByText(/Not trading/)).toBeInTheDocument();
    }
    for (const row of rowsIn("Session 55")) expect(within(row).queryByText(/Not trading/)).toBeNull();
    expect(within(block("Session 52")).getByText("Closed")).toBeInTheDocument();
    expect(within(block("Session 53")).getByText("Resolved")).toBeInTheDocument();
  });
});

describe("each member's chart keeps its own start and close", () => {
  const charted = async (name: string) => {
    await userEvent.click(screen.getByRole("tab", { name }));
    const chart = await screen.findByTestId("session-chart");
    return { start: Number(chart.dataset.start), end: chart.dataset.end };
  };

  it("starts each member at its own opening and ends a closed one at its close, a trading one now", async () => {
    const closed = memberDetail("61", 1, {
      openedAt: new Date((NOW - 30 * HOUR) * 1000),
      closesAt: new Date((NOW - 6 * HOUR) * 1000),
    });
    const trading = memberDetail("62", 1, {
      openedAt: new Date((NOW - 10 * HOUR) * 1000),
      closesAt: new Date((NOW + 10 * HOUR) * 1000),
    });
    holds([
      { detail: closed, pools: "empty", chart: chartOf(closed) },
      { detail: trading, chart: chartOf(trading) },
    ]);
    renderGroup();

    expect(await charted("Session 61")).toEqual({ start: NOW - 30 * HOUR, end: String(NOW - 6 * HOUR) });
    const late = await charted("Session 62");
    expect(late.start).toBe(NOW - 10 * HOUR);
    expect(Number(late.end)).toBeGreaterThanOrEqual(NOW);
  });

  it("ends a member trading past its resolution date now, not at that date", async () => {
    const outlasting = memberDetail("63", 1, {
      openedAt: new Date((NOW - 30 * HOUR) * 1000),
      closesAt: new Date((NOW - 6 * HOUR) * 1000),
    });
    holds([{ detail: outlasting, pools: "live", chart: chartOf(outlasting) }]);
    renderGroup();

    const { end } = await charted("Session 63");
    expect(Number(end)).toBeGreaterThanOrEqual(NOW);
  });
});

describe("a member whose pools cannot be read", () => {
  it("shows its status as unknown past its resolution date, and ends its chart at that date", async () => {
    const unread = memberDetail("71", 1, {
      openedAt: new Date((NOW - 30 * HOUR) * 1000),
      closesAt: new Date((NOW - 6 * HOUR) * 1000),
    });
    holds([{ detail: unread, pools: "failed", chart: chartOf(unread) }]);
    renderGroup();

    await waitFor(() => expect(within(block("Session 71")).getByText("Status unknown")).toBeInTheDocument());
    expect(within(block("Session 71")).queryByText("Trading")).toBeNull();
    expect(screen.getByText(/Could not read this session's decision prices/)).toBeInTheDocument();
    const chart = await screen.findByTestId("session-chart");
    expect(chart.dataset.end).toBe(String(NOW - 6 * HOUR));
  });

  it("shows it as trading before its resolution date", async () => {
    holds([{ detail: memberDetail("72", 1), pools: "failed" }]);
    renderGroup();

    await waitFor(() => expect(within(block("Session 72")).getByText("Trading")).toBeInTheDocument());
    expect(within(block("Session 72")).queryByText("Status unknown")).toBeNull();
  });
});

describe("a group the indexer does not hold", () => {
  it("says there is no such group", () => {
    world.group = null;
    renderGroup();

    expect(screen.getByText("No group found")).toBeInTheDocument();
  });

  it("says the group could not be loaded where the read failed", () => {
    world.group = "failed";
    renderGroup();

    expect(screen.getByText("Could not load this group")).toBeInTheDocument();
  });
});

import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import fc from "fast-check";
import { formatEther } from "viem";
import { describe, expect, it, vi } from "vitest";

import { branch, owner, session } from "../../flow/__tests__/support/session";
import { planSeed } from "../../flow/plan";
import type { LiquidityRun } from "../../hooks/useLiquidityRun";
import type { LiquidityProgress, SeedInput } from "../../types";
import { LiquidityDialog } from "../LiquidityDialog";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useAccount: () => ({ connector: undefined, isConnected: false }),
}));

const WAD = 10n ** 18n;
const NAME = "Movie A";
const ONE = session([branch(1)]);
const SMALLEST_SHOWN_AT_SIX_DECIMALS = 10n ** 12n;

type Path = "typed" | "held";
const PATHS: Path[] = ["typed", "held"];

const seedLeavingSdaiDust = (dust: bigint, depth = 10n * WAD): SeedInput => ({
  session: ONE,
  owner,
  total: depth + dust,
  collateral: "sDAI",
  chainTime: 1_900_000_000n,
  branches: [
    {
      depth,
      upPriceBps: 5_000n,
      pools: { up: { status: "missing" }, down: { status: "missing" } },
    },
  ],
});

const runFor = (path: Path, input: SeedInput): LiquidityRun => {
  const progress: LiquidityProgress =
    path === "held"
      ? { stage: "review", kind: "seed", rows: [], signatures: { done: 0, total: 0 }, request: { kind: "seed", input } }
      : { stage: "idle", rows: [], signatures: { done: 0, total: 0 } };
  return {
    progress,
    start: () => {},
    resume: () => {},
    retry: () => {},
    reset: () => {},
    discard: () => {},
    isRunning: false,
    isHeld: path === "held",
  };
};

const wrap = (children: ReactNode) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

function openPopup(input: SeedInput, path: Path) {
  render(
    wrap(
      <LiquidityDialog
        isOpen
        onClose={() => {}}
        names={[NAME]}
        pools={{ session: ONE, branches: input.branches.map((each) => each.pools) }}
        owner={owner}
        balances={{
          branches: [{ outcome: 0n, up: 0n, down: 0n, invalid: 0n }],
          parentInvalid: 0n,
          collateral: 10_000n * WAD,
          native: 10_000n * WAD,
        }}
        chainTime={input.chainTime}
        closed={false}
        tradeWallet={{ data: undefined, error: null }}
        run={runFor(path, input)}
      />,
    ),
  );
  if (path === "typed") {
    fireEvent.change(screen.getByLabelText("Total"), { target: { value: formatEther(input.total) } });
    fireEvent.change(screen.getByLabelText(`${NAME} Depth`), {
      target: { value: formatEther(input.branches[0]!.depth) },
    });
  }
  const toggle = screen.getByRole("button", { name: /^Steps and leftovers/ });
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
  const stays = screen.getByRole("heading", { name: "Stays in your wallet" }).closest("section")!;
  return {
    stays,
    rows: within(stays)
      .queryAllByRole("listitem")
      .map((row) => row.textContent ?? ""),
  };
}

const sdaiRows = (rows: string[]) => rows.filter((row) => row.includes("sDAI"));
const parentInvalidRows = (rows: string[]) =>
  rows.filter((row) => row.includes("INVALID") && !row.includes(`${NAME} INVALID`));
const branchInvalidRows = (rows: string[]) => rows.filter((row) => row.includes(`${NAME} INVALID`));
const shownNumber = (row: string) => Number((row.match(/\d[\d,]*(\.\d+)?/)?.[0] ?? "0").replaceAll(",", ""));
const readsZero = (row: string) => shownNumber(row) === 0;

describe.each(PATHS)("the Add liquidity popup's leftovers, %s", (path) => {
  it("A1: lists no row for a leftover too small to display, and keeps the rounding dust line that covers it", () => {
    const input = seedLeavingSdaiDust(1n);
    expect(planSeed(input).leftovers).toContainEqual({ token: ONE.collateral, amount: 1n });

    const { stays, rows } = openPopup(input, path);

    expect(sdaiRows(rows)).toEqual([]);
    expect(rows.filter(readsZero)).toEqual([]);
    expect(within(stays).getByText(/Rounding dust of a few wei per token may stay too/)).toBeInTheDocument();
  });

  it("A2: still lists the leftovers large enough to display beside the dust one", () => {
    const input = seedLeavingSdaiDust(1n);
    const parentInvalid = planSeed(input).leftovers.find((each) => each.token === ONE.parentInvalid)!;
    expect(parentInvalid.amount).toBeGreaterThanOrEqual(SMALLEST_SHOWN_AT_SIX_DECIMALS);

    const { rows } = openPopup(input, path);

    expect(parentInvalidRows(rows)).toHaveLength(1);
    expect(readsZero(parentInvalidRows(rows)[0]!)).toBe(false);
    expect(branchInvalidRows(rows)).toHaveLength(1);
    expect(shownNumber(branchInvalidRows(rows)[0]!)).toBe(5);
  });

  it("A2: lists an sDAI leftover once it is large enough to display", () => {
    const { rows } = openPopup(seedLeavingSdaiDust(SMALLEST_SHOWN_AT_SIX_DECIMALS), path);

    expect(sdaiRows(rows)).toHaveLength(1);
    expect(readsZero(sdaiRows(rows)[0]!)).toBe(false);
  });
});

describe("the Add liquidity popup's leftovers over many seeds", () => {
  it("A1, A2: no listed leftover reads 0, the sDAI leftover is listed exactly when it displays, the INVALID ones stay", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...PATHS),
        fc.bigInt({ min: 1n, max: SMALLEST_SHOWN_AT_SIX_DECIMALS * 1_000n }),
        fc.bigInt({ min: WAD, max: 1_000n * WAD }),
        (path, dust, depth) => {
          cleanup();
          const { rows } = openPopup(seedLeavingSdaiDust(dust, depth), path);

          expect(rows.filter(readsZero)).toEqual([]);
          expect(sdaiRows(rows)).toHaveLength(dust >= SMALLEST_SHOWN_AT_SIX_DECIMALS ? 1 : 0);
          expect(parentInvalidRows(rows)).toHaveLength(1);
          expect(branchInvalidRows(rows)).toHaveLength(1);
        },
      ),
      { numRuns: 40, seed: 20261112 },
    );
  });
});

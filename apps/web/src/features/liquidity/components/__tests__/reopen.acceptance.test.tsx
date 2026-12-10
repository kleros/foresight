import { useState, type ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc from "fast-check";
import { parseUnits } from "viem";
import { describe, expect, it, vi } from "vitest";

import { branch, owner, session } from "../../flow/__tests__/support/session";
import type { LiquidityRun } from "../../hooks/useLiquidityRun";
import type { LiquidityProgress, SeedInput, SessionPools } from "../../types";
import { LiquidityDialog } from "../LiquidityDialog";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("wagmi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("wagmi")>()),
  useAccount: () => ({ connector: undefined, isConnected: false }),
}));

const WAD = 10n ** 18n;
const NAMES = ["Denis Villeneuve", "Greta Gerwig"];
const TWO = session([branch(1), branch(2)]);
const CHAIN_TIME = 1_900_000_000n;

const POOLS: SessionPools = {
  session: TWO,
  branches: TWO.branches.map(() => ({ up: { status: "missing" }, down: { status: "missing" } })),
};
const BALANCES = {
  branches: TWO.branches.map(() => ({ outcome: 0n, up: 0n, down: 0n, invalid: 0n })),
  parentInvalid: 0n,
  collateral: 10_000n * WAD,
  native: 10_000n * WAD,
};

const STORED: SeedInput = {
  session: TWO,
  owner,
  total: 7n * WAD,
  collateral: "sDAI",
  chainTime: CHAIN_TIME,
  branches: TWO.branches.map((_, index) => ({
    depth: (7n - BigInt(index)) * WAD,
    upPriceBps: 6_000n,
    pools: { up: { status: "missing" }, down: { status: "missing" } },
  })),
};

const runAt = (progress: LiquidityProgress | null): LiquidityRun => ({
  progress,
  start: () => {},
  resume: () => {},
  retry: () => {},
  reset: () => {},
  discard: () => {},
  isRunning: progress?.stage === "signing" || progress?.stage === "confirming",
  isHeld: progress !== null && progress.stage !== "idle" && progress.stage !== "complete",
});

const IDLE: LiquidityProgress = { stage: "idle", rows: [], signatures: { done: 0, total: 0 } };
const COMPLETE: LiquidityProgress = {
  stage: "complete",
  kind: "seed",
  rows: [],
  signatures: { done: 3, total: 3 },
  request: { kind: "seed", input: STORED },
};
const HELD: LiquidityProgress = {
  stage: "review",
  kind: "seed",
  rows: [],
  signatures: { done: 0, total: 3 },
  request: { kind: "seed", input: STORED },
};
const RUNNING: LiquidityProgress = {
  stage: "signing",
  kind: "seed",
  rows: [],
  signatures: { done: 1, total: 3 },
  signature: { position: 2, total: 3, status: "awaiting-signature" },
  request: { kind: "seed", input: STORED },
};

const OPEN = "Open the Add liquidity popup";

function MarketPageWithPopup({ run }: { run: LiquidityRun }) {
  const [isOpen, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {OPEN}
      </button>
      <LiquidityDialog
        isOpen={isOpen}
        onClose={() => setOpen(false)}
        names={NAMES}
        pools={POOLS}
        owner={owner}
        balances={BALANCES}
        chainTime={CHAIN_TIME}
        closed={false}
        tradeWallet={{ data: undefined, error: null }}
        run={run}
      />
    </>
  );
}

const wrap = (children: ReactNode) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const page = (progress: LiquidityProgress | null) => wrap(<MarketPageWithPopup run={runAt(progress)} />);

const popup = () => screen.getByRole("dialog", { name: "Add liquidity" });
const totalField = () => within(popup()).getByLabelText<HTMLInputElement>("Total");
const depthField = (name: string) => within(popup()).getByLabelText<HTMLInputElement>(`${name} Depth`);
const priceField = (name: string) => within(popup()).getByLabelText<HTMLInputElement>(`${name} UP price`);

const fields = () => ({
  total: totalField().value,
  depths: NAMES.map((name) => depthField(name).value),
  prices: NAMES.map((name) => priceField(name).value),
});

async function closePopup() {
  fireEvent.click(within(popup()).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add liquidity" })).toBeNull());
}

async function reopenPopup() {
  fireEvent.click(screen.getByRole("button", { name: OPEN }));
  await screen.findByRole("dialog", { name: "Add liquidity" });
}

function freshFields(progress: LiquidityProgress | null) {
  render(page(progress));
  const shown = fields();
  cleanup();
  return shown;
}

const NO_RUN_HELD: [string, LiquidityProgress | null][] = [
  ["with no run read yet", null],
  ["before any run", IDLE],
  ["after a run completed", COMPLETE],
];

describe.each(NO_RUN_HELD)("A1: reopening the Add liquidity popup %s", (_when, progress) => {
  it("A1: starts from an empty total and default depths and prices after a total, a depth and a price were typed", async () => {
    const fresh = freshFields(progress);
    expect(fresh.total).toBe("");
    const user = userEvent.setup();
    render(page(progress));

    await user.type(totalField(), "10");
    await user.clear(depthField(NAMES[1]!));
    await user.type(depthField(NAMES[1]!), "4");
    await user.clear(priceField(NAMES[0]!));
    await user.type(priceField(NAMES[0]!), "0.7");
    expect(fields()).not.toEqual(fresh);

    await closePopup();
    await reopenPopup();

    expect(fields()).toEqual(fresh);
  });

  it('A1: typing "10" again after reopening reads "10", not "1010", and every depth follows it', async () => {
    const user = userEvent.setup();
    render(page(progress));

    await user.type(totalField(), "10");
    await user.clear(depthField(NAMES[1]!));
    await user.type(depthField(NAMES[1]!), "4");
    await closePopup();
    await reopenPopup();
    await user.type(totalField(), "10");

    expect(totalField().value).toBe("10");
    expect(NAMES.map((name) => depthField(name).value)).toEqual(["10", "10"]);
  });
});

describe("A1: reopening the Add liquidity popup over many typed forms", () => {
  it("A1: whatever was typed, the reopened popup shows what a first opening shows", async () => {
    const runs = [null, IDLE, COMPLETE];
    const fresh = runs.map(freshFields);
    const amount = fc.stringMatching(/^[1-9]\d{0,3}(\.\d{1,4})?$/);
    const price = fc.stringMatching(/^0\.[1-9]\d?$/);

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: runs.length - 1 }),
        amount,
        fc.array(fc.option(amount, { nil: undefined }), { minLength: 2, maxLength: 2 }),
        fc.array(fc.option(price, { nil: undefined }), { minLength: 2, maxLength: 2 }),
        async (run, total, depths, prices) => {
          cleanup();
          render(page(runs[run]!));

          fireEvent.change(totalField(), { target: { value: total } });
          NAMES.forEach((name, index) => {
            const depth = depths[index];
            if (depth !== undefined) fireEvent.change(depthField(name), { target: { value: depth } });
            const each = prices[index];
            if (each !== undefined) fireEvent.change(priceField(name), { target: { value: each } });
          });
          await closePopup();
          await reopenPopup();

          expect(fields()).toEqual(fresh[run]);
        },
      ),
      { numRuns: 25, seed: 20261210 },
    );
    cleanup();
  });
});

describe("A2: reopening the Add liquidity popup over a held or running seed", () => {
  const STORED_VALUES = {
    total: STORED.total,
    depths: STORED.branches.map((each) => each.depth),
    prices: STORED.branches.map((each) => each.upPriceBps),
  };
  const shownValues = () => {
    const shown = fields();
    return {
      total: parseUnits(shown.total, 18),
      depths: shown.depths.map((depth) => parseUnits(depth, 18)),
      prices: shown.prices.map((price) => parseUnits(price, 4)),
    };
  };

  it("A2: a held seed still shows the request it signs after closing and reopening", async () => {
    const user = userEvent.setup();
    const view = render(page(IDLE));
    await user.type(totalField(), "10");

    view.rerender(page(HELD));
    expect(shownValues()).toEqual(STORED_VALUES);
    await closePopup();
    await reopenPopup();

    expect(shownValues()).toEqual(STORED_VALUES);
  });

  it("A2: a seed that started running while the popup was closed shows the request it signs on reopen", async () => {
    const view = render(page(HELD));
    await closePopup();

    view.rerender(page(RUNNING));
    await reopenPopup();

    expect(shownValues()).toEqual(STORED_VALUES);
  });
});

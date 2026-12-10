"use client";

import { useMemo } from "react";

import type { Address } from "viem";

import { formatAmount, formatDisplayAmount, parseAmount } from "@/utils/amount";

import type { ExecutorState } from "@/lib/trade-executor/types";

import { LIQUIDITY_CLOSED_REASON } from "@/config/liquidity";

import { tokenLabels, type TokenAmount } from "./useSessionLiquidity";
import { useAtomicBatching } from "../api/getAtomicBatching";
import { useSDaiPreviewDeposit, type LiquidityBalances } from "../api/getLiquidityBalances";
import { BPS, bpsForSqrtPrice } from "../flow/math";
import { planSeed } from "../flow/plan";
import { MAX_SEED_PRICE_BPS, MIN_SEED_PRICE_BPS, TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES } from "../oracle/tolerances";
import { fitsOneBatch } from "../run/driver";
import { rowsOf } from "../run/rows";
import type { LiquidityRequest, SeedCollateral, SeedInput, SeedPlan, SessionPools } from "../types";
import type { PlannedRow } from "../utils/runSteps";

const PRICE_DECIMALS = 4;
export const DEFAULT_UP_PRICE = formatAmount(BPS / 2n, PRICE_DECIMALS);

/** What the visitor typed; an undefined entry has not been edited and takes its default. */
export interface SeedForm {
  total: string;
  collateral: SeedCollateral;
  depths: (string | undefined)[];
  prices: (string | undefined)[];
  /** Seed through the owner's trade wallet instead of from the wallet itself. */
  tradeWallet: boolean;
}

/** The owner's trade wallet as read: where it is or will be deployed, or why it cannot be read. */
export interface TradeWalletRead {
  data: ExecutorState | undefined;
  error: Error | null;
}

/** A seed request as the form shows it, every wei of it, so a stored run's fields read what it signs. */
export const formOf = (input: SeedInput): SeedForm => ({
  total: formatAmount(input.total, 18, 18),
  collateral: input.collateral,
  depths: input.branches.map((branch) => formatAmount(branch.depth, 18, 18)),
  prices: input.branches.map((branch) => formatAmount(branch.upPriceBps, PRICE_DECIMALS)),
  tradeWallet: input.tradeWallet !== undefined,
});

const childIsToken0 = (child: Address, outcome: Address) => BigInt(child) < BigInt(outcome);

/** UP's price where a pool of the branch holds liquidity: the UP pool's own, else one less the DOWN pool's (L2, L3). */
function lockedUpBps(pools: SessionPools, index: number): bigint | undefined {
  const tokens = pools.session.branches[index]!;
  const { up, down } = pools.branches[index]!;
  if (up.status === "live") return bpsForSqrtPrice(up.sqrtPriceX96, childIsToken0(tokens.upToken, tokens.outcome));
  if (down.status === "live")
    return BPS - bpsForSqrtPrice(down.sqrtPriceX96, childIsToken0(tokens.downToken, tokens.outcome));
  return undefined;
}

function planned(input: SeedInput): SeedPlan | undefined {
  try {
    return planSeed(input);
  } catch {
    return undefined;
  }
}

/** The popup's figures for `plan`: what each pool gets, what stays in the wallet, and the timeline's rows. */
function shownOf(input: SeedInput, plan: SeedPlan, names: string[]) {
  const label = tokenLabels(input.session, names);
  const amount = (token: Address, value: bigint): TokenAmount => ({ label: label(token), amount: value });
  return {
    pools: plan.branches.map((branch, index) => ({
      name: names[index] ?? "",
      up: [
        amount(branch.pools.up.token0, branch.pools.up.amount0),
        amount(branch.pools.up.token1, branch.pools.up.amount1),
      ],
      down: [
        amount(branch.pools.down.token0, branch.pools.down.amount0),
        amount(branch.pools.down.token1, branch.pools.down.amount1),
      ],
    })),
    leftovers: plan.leftovers
      .filter((each) => formatDisplayAmount(each.amount, 18) !== "0")
      .map((each) => amount(each.token, each.amount)),
    /** The timeline's rows: the parent split, then each branch, with their signature counts. */
    steps: rowsOf({ kind: "seed", input }, plan.steps).map((row): PlannedRow => ({
      id: row.id,
      signatures: row.stepIds.length,
    })),
  };
}

type TradeWalletSuggestion = "always" | "unless batching";

export type TradeWalletNote = "signs one by one" | "checking batching";

function tradeWalletSuggestion(
  form: SeedForm,
  request: LiquidityRequest,
  plan: SeedPlan,
): TradeWalletSuggestion | undefined {
  if (form.tradeWallet || plan.steps.length <= TRADE_WALLET_SUGGESTED_ABOVE_SIGNATURES) return undefined;
  return fitsOneBatch(request, plan.steps) ? "unless batching" : "always";
}

function tradeWalletNoteOf(
  suggestion: TradeWalletSuggestion | undefined,
  batching: { data?: boolean; isError: boolean },
): TradeWalletNote | undefined {
  if (suggestion === "always") return "signs one by one";
  if (suggestion === undefined || batching.data === true) return undefined;
  return batching.data === false || batching.isError ? "signs one by one" : "checking batching";
}

/** A stored seed's own fields and plan: its pools, chain time and sDAI rate, not today's. */
function storedSeed(stored: SeedInput, names: string[]) {
  const pools: SessionPools = { session: stored.session, branches: stored.branches.map((branch) => branch.pools) };
  const form = formOf(stored);
  const fields = stored.branches.map((_, index) => ({
    depth: form.depths[index]!,
    price: form.prices[index]!,
    priceLocked: lockedUpBps(pools, index) !== undefined,
  }));
  const plan = planned(stored);
  const request: LiquidityRequest = { kind: "seed", input: stored };
  return plan
    ? { fields, problem: undefined, request, shown: shownOf(stored, plan, names) }
    : { fields, problem: "This run's plan can't be read back.", request };
}

/**
 * The popup's form read against the pools: each field's shown value, the plan, why it cannot be signed yet, and
 * whether to suggest the trade wallet because the seed asks this wallet for many signatures one at a time.
 */
export function useLiquiditySeed({
  pools,
  owner,
  names,
  balances,
  chainTime,
  closed,
  form,
  tradeWallet,
  stored,
}: {
  pools: SessionPools | undefined;
  owner: Address | undefined;
  names: string[];
  balances: LiquidityBalances | undefined;
  chainTime: bigint | undefined;
  closed: boolean;
  form: SeedForm;
  tradeWallet: TradeWalletRead;
  /** The request a held run signs: shown as it is, never planned again from live reads. */
  stored?: SeedInput;
}) {
  const total = parseAmount(form.total, 18) ?? undefined;
  const previewDeposit = useSDaiPreviewDeposit(
    form.collateral === "xDAI" ? pools?.session.collateral : undefined,
    form.collateral === "xDAI" ? total : undefined,
  );

  const seed = useMemo(() => {
    if (stored) return { ...storedSeed(stored, names), tradeWalletSuggestion: undefined };
    const count = pools?.branches.length ?? 0;
    const locked = Array.from({ length: count }, (_, index) => (pools ? lockedUpBps(pools, index) : undefined));
    const fields = locked.map((bps, index) => ({
      depth: form.depths[index] ?? form.total,
      price: bps !== undefined ? formatAmount(bps, PRICE_DECIMALS) : (form.prices[index] ?? DEFAULT_UP_PRICE),
      priceLocked: bps !== undefined,
    }));
    const depths = fields.map((field) => parseAmount(field.depth, 18));
    const prices = fields.map((field, index) => locked[index] ?? parseAmount(field.price, PRICE_DECIMALS));
    const inRange = (bps: bigint | null) => bps !== null && bps >= MIN_SEED_PRICE_BPS && bps <= MAX_SEED_PRICE_BPS;
    // a live DOWN pool mints at its own price, which UP's locked price does not show
    const downPrices = Array.from({ length: count }, (_, index) => {
      const down = pools?.branches[index]?.down;
      const tokens = pools?.session.branches[index];
      return down?.status === "live" && down.liquidity > 0n && tokens
        ? bpsForSqrtPrice(down.sqrtPriceX96, childIsToken0(tokens.downToken, tokens.outcome))
        : undefined;
    });

    const problem = (() => {
      if (closed) return LIQUIDITY_CLOSED_REASON;
      if (!owner) return "Connect a wallet to add liquidity.";
      if (!pools || chainTime === undefined) return "Reading the pools…";
      if (total === undefined) return "Enter a total.";
      if (depths.some((depth) => depth === null)) return "Enter a depth for each branch.";
      if (depths.some((depth) => depth !== null && depth > total)) return "A branch can't be deeper than the total.";
      const [min, max] = [MIN_SEED_PRICE_BPS, MAX_SEED_PRICE_BPS].map((bps) => formatAmount(bps, PRICE_DECIMALS));
      if (!prices.every(inRange)) return `An UP price is between ${min} and ${max}.`;
      if (!downPrices.every((bps) => bps === undefined || inRange(bps))) {
        return `A DOWN pool's own price is outside ${min} to ${max}, so this session can't be seeded here.`;
      }
      if (form.collateral === "xDAI" && previewDeposit.data === undefined) return "Reading the sDAI rate…";
      if (form.tradeWallet && tradeWallet.error) return tradeWallet.error.message;
      if (form.tradeWallet && !tradeWallet.data) return "Reading your trade wallet…";
      return undefined;
    })();
    // the plan is shown whenever the form reads, even where it cannot be signed yet
    if (!pools || !owner || chainTime === undefined || total === undefined) return { fields, problem };
    if (!depths.every((depth) => depth !== null && depth <= total) || !prices.every(inRange))
      return { fields, problem };
    if (!downPrices.every((bps) => bps === undefined || inRange(bps))) return { fields, problem };
    if (form.collateral === "xDAI" && previewDeposit.data === undefined) return { fields, problem };
    const wallet = tradeWallet.data;
    if (form.tradeWallet && (tradeWallet.error || !wallet)) return { fields, problem };

    const input: SeedInput = {
      session: pools.session,
      owner,
      total,
      collateral: form.collateral,
      ...(form.collateral === "xDAI" ? { previewDeposit: previewDeposit.data } : {}),
      chainTime,
      branches: pools.branches.map((branchPools, index) => ({
        depth: depths[index]!,
        upPriceBps: prices[index]!,
        pools: branchPools,
      })),
      ...(form.tradeWallet && wallet
        ? { tradeWallet: { address: wallet.deployed ?? wallet.predicted, deployed: wallet.deployed !== null } }
        : {}),
    };
    const plan = planned(input);
    if (!plan) return { fields, problem: problem ?? "Too small to seed. Raise the amounts." };

    const balance = form.collateral === "sDAI" ? balances?.collateral : balances?.native;
    const request: LiquidityRequest = { kind: "seed", input };
    return {
      fields,
      problem: problem ?? (balance !== undefined && total > balance ? `Not enough ${form.collateral}.` : undefined),
      request,
      shown: shownOf(input, plan, names),
      tradeWalletSuggestion: tradeWalletSuggestion(form, request, plan),
    };
  }, [
    pools,
    owner,
    names,
    balances,
    chainTime,
    closed,
    form,
    tradeWallet.data,
    tradeWallet.error,
    total,
    previewDeposit.data,
    stored,
  ]);
  const batching = useAtomicBatching(owner, seed.tradeWalletSuggestion === "unless batching");
  return { ...seed, tradeWalletNote: tradeWalletNoteOf(seed.tradeWalletSuggestion, batching) };
}

import { realisedPnl, type RealisedPnl, type RealisedPnlInput } from "@/features/resolution/utils/realisedPnl";

/** sDAI wei. */
export interface Settlement {
  pnl: RealisedPnl;
  /** What the tokens still held pay, the settled options only; redeemed payouts are in `pnl` alone. */
  held: bigint;
}

/** The held part is the same valuation with no cost and no redeems, so a redeem moves value out of it and nowhere else. */
export const settlementOf = (input: RealisedPnlInput): Settlement => ({
  pnl: realisedPnl(input),
  held: realisedPnl({ ...input, splits: [], redeems: [] }).session.payout,
});

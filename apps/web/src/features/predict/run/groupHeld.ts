import type { GroupHeldTo } from "./groupDriver";
import type { ShareSlice } from "../flow/group";
import type { CreditsSwapPreview, HeldTo, ShownPlans } from "../flow/types";
import { shownSplit } from "../utils/funding";

/** The collateral `slice` splits as shown: its cash, and what its own credits swap's floor mints; undefined unquoted. */
export const sliceSplit = (slice: ShareSlice, credits: CreditsSwapPreview | undefined): bigint | undefined =>
  shownSplit(
    { collateralIn: slice.share, creditsIn: slice.credits },
    credits?.amount === slice.credits ? credits.minted : undefined,
  );

/** One question's pricing as its Details showed it, with the slice and slippage it was priced for. */
export interface ShownPricing {
  slice: ShareSlice;
  tradeBps: number;
  creditsBps: number;
  /** Each option's plan; absent until every option's pools are read. */
  plans?: ShownPlans;
  /** The swap of the slice's credits; absent where it spends none or has no quote. */
  credits?: CreditsSwapPreview;
}

/**
 * What each funded session's sub-run is held to: the plans and credits swap shown for the slice and slippage it runs
 * with. A session shown for other ones, or not priced, is held to no plans, which stops it at moved before it signs.
 */
export function groupHeldTo(
  sessions: readonly { sessionId: string; slice: ShareSlice }[],
  shown: Readonly<Record<string, ShownPricing | undefined>>,
  slippage: { tradeBps: number; creditsBps: number },
): GroupHeldTo {
  const held: Record<string, HeldTo> = {};
  for (const { sessionId, slice } of sessions) {
    if (slice.share === 0n) continue;
    const seen = shown[sessionId];
    const same =
      seen !== undefined &&
      seen.slice.share === slice.share &&
      seen.slice.cash === slice.cash &&
      seen.slice.credits === slice.credits &&
      seen.tradeBps === slippage.tradeBps &&
      seen.creditsBps === slippage.creditsBps;
    const credits = same && slice.credits > 0n && seen.credits?.amount === slice.credits ? seen.credits : undefined;
    held[sessionId] = { plans: (same && seen.plans) || {}, ...(credits ? { credits } : {}) };
  }
  return held;
}

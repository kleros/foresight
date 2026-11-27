import type { ReactElement } from "react";

/** One session of a grouped prediction, as the review lists it. */
export interface GroupShareRow {
  sessionId: string;
  title: string;
  /** Events the visitor moved in this session. */
  moved: number;
  /** The collateral at risk on each moved event at this session's share. */
  atRiskPerEvent: bigint;
}

export interface GroupShareReviewProps {
  /** In run order; the last one's share is derived while adjusting. */
  sessions: readonly GroupShareRow[];
  total: bigint;
  /** One per session, summing to `total`. */
  shares: readonly bigint[];
  collateral: { symbol: string; decimals: number };
  /** Called with every session's share, the last derived, once an edit is accepted. */
  onSharesChange: (shares: bigint[]) => void;
}

/**
 * Each session's share and the collateral at risk per moved event, in a list item per session. "Adjust" opens a field
 * per session but the last, labelled with the session's title.
 */
export const GroupShareReview: (props: GroupShareReviewProps) => ReactElement = () => {
  throw new Error("not implemented");
};

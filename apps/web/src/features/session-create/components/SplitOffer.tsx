import type { SessionDraft } from "../types/draft";
import type { SplitOfferVariant } from "../utils/splitDraft";

export type SplitOfferProps = {
  draft: SessionDraft;
  /** Defaults to `SPLIT_OFFER_VARIANT`. */
  variant?: SplitOfferVariant;
  /** One question per part, in part order. */
  onConfirm: (questions: string[]) => void;
  onCancel?: () => void;
};

export const SplitOffer: (props: SplitOfferProps) => React.ReactNode = () => {
  throw new Error("not implemented");
};

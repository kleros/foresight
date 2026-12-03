import type { ExternalTrade, GroupQuestionTrade, GroupTrade, SessionDetail } from "@/features/sessions/types";
import { collateralVolume } from "@/features/sessions/utils/collateralVolume";

/** Signed collateral: a question's underlying counts 1/N collateral, N being that question's outcome count. */
const signedVolume = (detail: SessionDetail | undefined, underlying: bigint): number | null => {
  if (!detail) return null;
  const amount = collateralVolume(detail, underlying < 0n ? -underlying : underlying);
  return amount === null ? null : underlying < 0n ? -amount : amount;
};

const sum = (values: (number | null)[]): number | null =>
  values.some((value) => value === null) ? null : values.reduce<number>((total, value) => total + (value ?? 0), 0);

export const detailOf = (details: readonly SessionDetail[], session: string) =>
  details.find((detail) => detail.id === session);

const detailOfMarket = (details: readonly SessionDetail[], market: string) =>
  details.find((detail) => detail.options.some((option) => option.market.toLowerCase() === market.toLowerCase()));

/** Collateral one question took; null until its session is read. */
export const questionCollateral = (details: readonly SessionDetail[], question: GroupQuestionTrade) =>
  signedVolume(detailOf(details, question.session), question.trade.cost);

const externalCollateral = (details: readonly SessionDetail[], trade: ExternalTrade) =>
  sum(trade.legs.map((leg) => signedVolume(detailOfMarket(details, leg.childMarket), leg.underlying)));

/** Collateral a trade put in, each question converted at its own outcome count; null while any is unread. */
export const tradeCollateral = (details: readonly SessionDetail[], trade: GroupTrade): number | null =>
  trade.kind === "external"
    ? externalCollateral(details, trade)
    : sum(trade.questions.map((question) => questionCollateral(details, question)));

/** An option's name across the group's questions. */
export const optionName = (details: readonly SessionDetail[], market: string): string | undefined =>
  detailOfMarket(details, market)?.options.find((option) => option.market.toLowerCase() === market.toLowerCase())?.name;

/** The events an external trade's legs touch, each named once in leg order. */
export const legNames = (details: readonly SessionDetail[], legs: readonly { childMarket: string }[]): string[] => [
  ...new Set(legs.map((leg) => optionName(details, leg.childMarket) ?? leg.childMarket)),
];

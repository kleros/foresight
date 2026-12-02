import type { DisplayBlock } from "@foresight/session-metadata";
import type { Address } from "viem";

import type { OptionScale } from "@/types/optionScale";

/** "resolved": the parent market has resolved. "unknown": its resolution could not be read. */
export type SessionStatus = "setting-up" | "trading" | "closed" | "resolved" | "unknown";

/** The fields every session read shares, whichever query fetched it. */
export interface SessionCore {
  /** The `sessionId` the factory assigned, which is also the entity id. */
  id: string;
  parentMarket: Address;
  deployer: Address;
  /** Metadata title, or the market name where metadata did not resolve. */
  name: string;
  /** Metadata description; null where metadata carried none. */
  description: string | null;
  /** Gateway URL, or null where there is no image or the uri was refused. */
  iconUri: string | null;
  heroUri: string | null;
  /** The Reality question's opening time, when answers can be submitted. */
  closesAt: Date | null;
}

/** One child market */
export interface SessionOption extends OptionScale {
  outcomeIndex: number;
  question: string;
  upToken: Address | null;
  downToken: Address | null;
  /** Burnt with UP and DOWN when a set is merged back; the router takes the whole partition. */
  invalidToken: Address | null;
  underlyingToken: Address | null;
  /** Display blocks with image uris already resolved against the gateway. */
  blocks: DisplayBlock[];
}

export interface SessionDetail extends SessionCore {
  question: string;
  itemName: string | null;
  itemNamePlural: string | null;
  /** False when the metadata document was unreachable or malformed. */
  metadataResolved: boolean;
  outcomeCount: number;
  deployedChildCount: number;
  /** True once every child market exists; until then the session cannot be traded. */
  setupComplete: boolean;
  openedAt: Date;
  /** The seer factory's collateral behind every market here; null where the read failed. */
  collateralToken: Address | null;
  collateralDecimals: number | null;
  collateralSymbol: string | null;
  /** The decision's INVALID outcome token */
  invalidToken: Address | null;
  /** Session-level display blocks, image uris already resolved against the gateway. */
  blocks: DisplayBlock[];
  options: SessionOption[];
}

export type SessionChartOption = OptionScale;

export interface SessionChartPoint {
  /** Unix seconds. */
  timestamp: number;
  /** Market estimate in the option's own unit. */
  value: number;
}

/** One option's estimate history, oldest first. */
export interface SessionChartSeries {
  option: SessionChartOption;
  points: SessionChartPoint[];
  /** The estimate the pool held before its first swap; undefined where it never priced. */
  seededValue?: number;
}

/** One series per option; an option whose pool never priced has no points. */
export type SessionChartData = SessionChartSeries[];

export type PoolSide = "UP" | "DOWN";

/** One option's UP or DOWN pool, as the indexer serves it; addresses lowercase. */
export interface SessionPool {
  id: Address;
  market: Address;
  side: PoolSide;
  outcomeToken: Address;
  underlyingToken: Address;
  /** Underlying per outcome token, 1e18-scaled; null until the pool prices. */
  underlyingPerOutcome: bigint | null;
  /** Lifetime amount swapped either way, in wei of each leg. */
  volumeUnderlying: bigint;
  volumeOutcome: bigint;
}

export interface SessionStats {
  /** Executors that have predicted in this session. */
  traders: number;
  /** Lifetime amount swapped through the session's pools, in underlying wei. */
  volumeUnderlying: bigint;
  /** The same swaps' outcome-token leg, in outcome-token wei. */
  volumeOutcome: bigint;
  pools: SessionPool[];
}

/** One option's slice of a prediction, as the indexer's `Prediction` row holds it; amounts in wei, prices 1e18-scaled. */
export interface TradeOption {
  childMarket: Address;
  /** Signed net movements over the transaction, positive into the trade wallet. */
  downDelta: bigint;
  upDelta: bigint;
  /** Balances once the transaction settled. */
  downBalance: bigint;
  upBalance: bigint;
  /** Totals over the side's swaps, signed from the trade wallet's side. */
  downSwapUnderlying: bigint;
  downSwapTokens: bigint;
  upSwapUnderlying: bigint;
  upSwapTokens: bigint;
  downAvgPrice: bigint | null;
  upAvgPrice: bigint | null;
  /** Pool prices as the transaction first moved the option's tokens and as it left the pool; null where unknown. */
  downPriceBefore: bigint | null;
  downPriceAfter: bigint | null;
  upPriceBefore: bigint | null;
  upPriceAfter: bigint | null;
}

/** One step a prediction took on an option, in wei; `logIndex` orders the steps within the transaction. */
export type TradeOperation =
  | { kind: "mint" | "merge"; logIndex: number; sets: bigint }
  | { kind: "swap"; logIndex: number; side: PoolSide; bought: boolean; tokens: bigint; underlying: bigint };

/** An option's slice of a prediction, with each mint, merge and swap it was made of in the order they ran. */
export interface TradeOptionDetail extends TradeOption {
  operations: TradeOperation[];
}

/** One transaction by one trade wallet, across every option it touched. */
export interface PredictionTrade {
  kind: "prediction";
  /** `transactionHash-executor` */
  id: string;
  transactionHash: string;
  blockNumber: bigint;
  /** Unix seconds. */
  timestamp: number;
  /** The trade wallet. */
  executor: Address;
  /** The account that owns the trade wallet. */
  owner: Address;
  options: TradeOptionDetail[];
  /** The options' `optionCost`, summed: underlying put in, negative where more came out. */
  cost: bigint;
}

/** One swap of an external transaction; underlying paid or received, in wei. */
export interface ExternalLeg {
  childMarket: Address;
  side: PoolSide;
  bought: boolean;
  underlying: bigint;
}

/** A transaction that swapped straight through the session's pools, outside any trade wallet. */
export interface ExternalTrade {
  kind: "external";
  /** The transaction hash. */
  id: string;
  transactionHash: string;
  blockNumber: bigint;
  /** Unix seconds. */
  timestamp: number;
  /** The transaction's sender; null where the indexer did not record one. */
  sender: Address | null;
  /** Its swaps through the session's pools, in log order. */
  legs: ExternalLeg[];
}

export type SessionTrade = PredictionTrade | ExternalTrade;

/** One question of a group prediction: its session and the one transaction that traded it. */
export interface GroupQuestionTrade {
  session: string;
  trade: PredictionTrade;
}

/** One trade wallet's run of transactions across a group's questions, as the indexer's `GroupPrediction` joins them. */
export interface GroupPredictionTrade {
  kind: "group";
  /** The indexer's `GroupPrediction` id. */
  id: string;
  blockNumber: bigint;
  /** Unix seconds, of the first transaction. */
  timestamp: number;
  executor: Address;
  owner: Address;
  /** In the order the transactions came. */
  questions: GroupQuestionTrade[];
}

export type GroupTrade = GroupPredictionTrade | ExternalTrade;

/** A pool's own holdings, keyed by lowercase pool address. */
export type PoolBalances = Record<string, { outcome: bigint; underlying: bigint }>;

export interface SessionSummary extends SessionCore {
  branchCount: number;
  /** Plural, e.g. "Movies". */
  branchNoun: string;
  keyword: string;
  /** Whether the parent market has resolved; undefined while unread or where the read failed. */
  resolved?: boolean;
  /** Whether the parent market resolved Invalid; set with `resolved`. */
  invalid?: boolean;
  /** The parent's winning options by name, on a resolved session once they are read. */
  winningOptionNames?: string[];
  /** True where the parent market's resolution could not be read. */
  resolutionUnknown?: boolean;
  /** Whether any of the session's pools holds liquidity, as the indexer last read it; undefined where it was not read. */
  hasLiquidity?: boolean;
  /** Where trading stops at a fixed time rather than when the pools empty: the legacy deployments. */
  tradingEndsAt?: Date;
  /** Overrides the market page link, for sessions this indexer does not hold. */
  href?: string;
  /** A group's card, which names no deployer. */
  group?: boolean;
  /** A group card's member sessions, whose states give the card its own. */
  members?: GroupCardMember[];
}

/** What a group card reads of one member session to tell its state. */
export type GroupCardMember = Pick<
  SessionSummary,
  "id" | "closesAt" | "hasLiquidity" | "resolved" | "resolutionUnknown"
>;

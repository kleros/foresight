/* eslint-disable */
import { TypedDocumentNode as DocumentNode } from '@graphql-typed-document-node/core';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = { [_ in K]?: never };
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  bigint: { input: string; output: string; }
  groupstatus: { input: any; output: any; }
  jsonb: { input: unknown; output: unknown; }
  numeric: { input: string; output: string; }
  timestamptz: { input: string; output: string; }
};

/** Boolean expression to compare columns of type "Boolean". All fields are combined with logical 'AND'. */
export type Boolean_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['Boolean']['input']>;
  _gt?: InputMaybe<Scalars['Boolean']['input']>;
  _gte?: InputMaybe<Scalars['Boolean']['input']>;
  _in?: InputMaybe<Array<Scalars['Boolean']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['Boolean']['input']>;
  _lte?: InputMaybe<Scalars['Boolean']['input']>;
  _neq?: InputMaybe<Scalars['Boolean']['input']>;
  _nin?: InputMaybe<Array<Scalars['Boolean']['input']>>;
};

/** columns and relationships of "ChildMarket" */
export type ChildMarket = {
  __typename?: 'ChildMarket';
  /** everything a child says beyond its name and colour */
  blocks: Scalars['jsonb']['output'];
  color?: Maybe<Scalars['String']['output']>;
  deployedAt: Scalars['numeric']['output'];
  /** resolved from the session's metadata document, keyed by parentOutcomeIndex */
  displayName?: Maybe<Scalars['String']['output']>;
  downToken: Scalars['String']['output'];
  /** child market address */
  id: Scalars['String']['output'];
  /** burnt alongside DOWN and UP when a set is merged back; the router takes the whole partition */
  invalidToken: Scalars['String']['output'];
  keyword: Scalars['String']['output'];
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound: Scalars['numeric']['output'];
  /** read from the Seer child market */
  marketName: Scalars['String']['output'];
  parentOutcome: Scalars['String']['output'];
  parentOutcomeIndex: Scalars['numeric']['output'];
  /** An array relationship */
  pools: Array<Pool>;
  /** An array relationship */
  predictions: Array<Prediction>;
  /** An object relationship */
  session?: Maybe<Session>;
  session_id: Scalars['String']['output'];
  /** An array relationship */
  tokens: Array<Token>;
  transactionHash: Scalars['String']['output'];
  underlyingToken: Scalars['String']['output'];
  upToken: Scalars['String']['output'];
  upperBound: Scalars['numeric']['output'];
};


/** columns and relationships of "ChildMarket" */
export type ChildMarketBlocksArgs = {
  path?: InputMaybe<Scalars['String']['input']>;
};


/** columns and relationships of "ChildMarket" */
export type ChildMarketPoolsArgs = {
  distinct_on?: InputMaybe<Array<Pool_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Pool_Order_By>>;
  where?: InputMaybe<Pool_Bool_Exp>;
};


/** columns and relationships of "ChildMarket" */
export type ChildMarketPredictionsArgs = {
  distinct_on?: InputMaybe<Array<Prediction_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Prediction_Order_By>>;
  where?: InputMaybe<Prediction_Bool_Exp>;
};


/** columns and relationships of "ChildMarket" */
export type ChildMarketTokensArgs = {
  distinct_on?: InputMaybe<Array<Token_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Token_Order_By>>;
  where?: InputMaybe<Token_Bool_Exp>;
};

/** order by aggregate values of table "ChildMarket" */
export type ChildMarket_Aggregate_Order_By = {
  avg?: InputMaybe<ChildMarket_Avg_Order_By>;
  count?: InputMaybe<Order_By>;
  max?: InputMaybe<ChildMarket_Max_Order_By>;
  min?: InputMaybe<ChildMarket_Min_Order_By>;
  stddev?: InputMaybe<ChildMarket_Stddev_Order_By>;
  stddev_pop?: InputMaybe<ChildMarket_Stddev_Pop_Order_By>;
  stddev_samp?: InputMaybe<ChildMarket_Stddev_Samp_Order_By>;
  sum?: InputMaybe<ChildMarket_Sum_Order_By>;
  var_pop?: InputMaybe<ChildMarket_Var_Pop_Order_By>;
  var_samp?: InputMaybe<ChildMarket_Var_Samp_Order_By>;
  variance?: InputMaybe<ChildMarket_Variance_Order_By>;
};

/** order by avg() on columns of table "ChildMarket" */
export type ChildMarket_Avg_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** Boolean expression to filter rows from the table "ChildMarket". All fields are combined with a logical 'AND'. */
export type ChildMarket_Bool_Exp = {
  _and?: InputMaybe<Array<ChildMarket_Bool_Exp>>;
  _not?: InputMaybe<ChildMarket_Bool_Exp>;
  _or?: InputMaybe<Array<ChildMarket_Bool_Exp>>;
  blocks?: InputMaybe<Jsonb_Comparison_Exp>;
  color?: InputMaybe<String_Comparison_Exp>;
  deployedAt?: InputMaybe<Numeric_Comparison_Exp>;
  displayName?: InputMaybe<String_Comparison_Exp>;
  downToken?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  invalidToken?: InputMaybe<String_Comparison_Exp>;
  keyword?: InputMaybe<String_Comparison_Exp>;
  lowerBound?: InputMaybe<Numeric_Comparison_Exp>;
  marketName?: InputMaybe<String_Comparison_Exp>;
  parentOutcome?: InputMaybe<String_Comparison_Exp>;
  parentOutcomeIndex?: InputMaybe<Numeric_Comparison_Exp>;
  pools?: InputMaybe<Pool_Bool_Exp>;
  predictions?: InputMaybe<Prediction_Bool_Exp>;
  session?: InputMaybe<Session_Bool_Exp>;
  session_id?: InputMaybe<String_Comparison_Exp>;
  tokens?: InputMaybe<Token_Bool_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
  underlyingToken?: InputMaybe<String_Comparison_Exp>;
  upToken?: InputMaybe<String_Comparison_Exp>;
  upperBound?: InputMaybe<Numeric_Comparison_Exp>;
};

/** order by max() on columns of table "ChildMarket" */
export type ChildMarket_Max_Order_By = {
  color?: InputMaybe<Order_By>;
  deployedAt?: InputMaybe<Order_By>;
  /** resolved from the session's metadata document, keyed by parentOutcomeIndex */
  displayName?: InputMaybe<Order_By>;
  downToken?: InputMaybe<Order_By>;
  /** child market address */
  id?: InputMaybe<Order_By>;
  /** burnt alongside DOWN and UP when a set is merged back; the router takes the whole partition */
  invalidToken?: InputMaybe<Order_By>;
  keyword?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  /** read from the Seer child market */
  marketName?: InputMaybe<Order_By>;
  parentOutcome?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  session_id?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  underlyingToken?: InputMaybe<Order_By>;
  upToken?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** order by min() on columns of table "ChildMarket" */
export type ChildMarket_Min_Order_By = {
  color?: InputMaybe<Order_By>;
  deployedAt?: InputMaybe<Order_By>;
  /** resolved from the session's metadata document, keyed by parentOutcomeIndex */
  displayName?: InputMaybe<Order_By>;
  downToken?: InputMaybe<Order_By>;
  /** child market address */
  id?: InputMaybe<Order_By>;
  /** burnt alongside DOWN and UP when a set is merged back; the router takes the whole partition */
  invalidToken?: InputMaybe<Order_By>;
  keyword?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  /** read from the Seer child market */
  marketName?: InputMaybe<Order_By>;
  parentOutcome?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  session_id?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  underlyingToken?: InputMaybe<Order_By>;
  upToken?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** Ordering options when selecting data from "ChildMarket". */
export type ChildMarket_Order_By = {
  blocks?: InputMaybe<Order_By>;
  color?: InputMaybe<Order_By>;
  deployedAt?: InputMaybe<Order_By>;
  displayName?: InputMaybe<Order_By>;
  downToken?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  invalidToken?: InputMaybe<Order_By>;
  keyword?: InputMaybe<Order_By>;
  lowerBound?: InputMaybe<Order_By>;
  marketName?: InputMaybe<Order_By>;
  parentOutcome?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  pools_aggregate?: InputMaybe<Pool_Aggregate_Order_By>;
  predictions_aggregate?: InputMaybe<Prediction_Aggregate_Order_By>;
  session?: InputMaybe<Session_Order_By>;
  session_id?: InputMaybe<Order_By>;
  tokens_aggregate?: InputMaybe<Token_Aggregate_Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  underlyingToken?: InputMaybe<Order_By>;
  upToken?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** select columns of table "ChildMarket" */
export enum ChildMarket_Select_Column {
  /** column name */
  Blocks = 'blocks',
  /** column name */
  Color = 'color',
  /** column name */
  DeployedAt = 'deployedAt',
  /** column name */
  DisplayName = 'displayName',
  /** column name */
  DownToken = 'downToken',
  /** column name */
  Id = 'id',
  /** column name */
  InvalidToken = 'invalidToken',
  /** column name */
  Keyword = 'keyword',
  /** column name */
  LowerBound = 'lowerBound',
  /** column name */
  MarketName = 'marketName',
  /** column name */
  ParentOutcome = 'parentOutcome',
  /** column name */
  ParentOutcomeIndex = 'parentOutcomeIndex',
  /** column name */
  SessionId = 'session_id',
  /** column name */
  TransactionHash = 'transactionHash',
  /** column name */
  UnderlyingToken = 'underlyingToken',
  /** column name */
  UpToken = 'upToken',
  /** column name */
  UpperBound = 'upperBound'
}

/** order by stddev() on columns of table "ChildMarket" */
export type ChildMarket_Stddev_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** order by stddev_pop() on columns of table "ChildMarket" */
export type ChildMarket_Stddev_Pop_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** order by stddev_samp() on columns of table "ChildMarket" */
export type ChildMarket_Stddev_Samp_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** Streaming cursor of the table "ChildMarket" */
export type ChildMarket_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: ChildMarket_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type ChildMarket_Stream_Cursor_Value_Input = {
  /** everything a child says beyond its name and colour */
  blocks?: InputMaybe<Scalars['jsonb']['input']>;
  color?: InputMaybe<Scalars['String']['input']>;
  deployedAt?: InputMaybe<Scalars['numeric']['input']>;
  /** resolved from the session's metadata document, keyed by parentOutcomeIndex */
  displayName?: InputMaybe<Scalars['String']['input']>;
  downToken?: InputMaybe<Scalars['String']['input']>;
  /** child market address */
  id?: InputMaybe<Scalars['String']['input']>;
  /** burnt alongside DOWN and UP when a set is merged back; the router takes the whole partition */
  invalidToken?: InputMaybe<Scalars['String']['input']>;
  keyword?: InputMaybe<Scalars['String']['input']>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Scalars['numeric']['input']>;
  /** read from the Seer child market */
  marketName?: InputMaybe<Scalars['String']['input']>;
  parentOutcome?: InputMaybe<Scalars['String']['input']>;
  parentOutcomeIndex?: InputMaybe<Scalars['numeric']['input']>;
  session_id?: InputMaybe<Scalars['String']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
  underlyingToken?: InputMaybe<Scalars['String']['input']>;
  upToken?: InputMaybe<Scalars['String']['input']>;
  upperBound?: InputMaybe<Scalars['numeric']['input']>;
};

/** order by sum() on columns of table "ChildMarket" */
export type ChildMarket_Sum_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** order by var_pop() on columns of table "ChildMarket" */
export type ChildMarket_Var_Pop_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** order by var_samp() on columns of table "ChildMarket" */
export type ChildMarket_Var_Samp_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** order by variance() on columns of table "ChildMarket" */
export type ChildMarket_Variance_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  /** the scalar range, 1e18-scaled like Reality's answers */
  lowerBound?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  upperBound?: InputMaybe<Order_By>;
};

/** columns and relationships of "Executor" */
export type Executor = {
  __typename?: 'Executor';
  deployedAt: Scalars['numeric']['output'];
  /** executor address */
  id: Scalars['String']['output'];
  owner: Scalars['String']['output'];
  /** An array relationship */
  positions: Array<Position>;
  /** An array relationship */
  predictions: Array<Prediction>;
  transactionHash: Scalars['String']['output'];
};


/** columns and relationships of "Executor" */
export type ExecutorPositionsArgs = {
  distinct_on?: InputMaybe<Array<Position_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Position_Order_By>>;
  where?: InputMaybe<Position_Bool_Exp>;
};


/** columns and relationships of "Executor" */
export type ExecutorPredictionsArgs = {
  distinct_on?: InputMaybe<Array<Prediction_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Prediction_Order_By>>;
  where?: InputMaybe<Prediction_Bool_Exp>;
};

/** Boolean expression to filter rows from the table "Executor". All fields are combined with a logical 'AND'. */
export type Executor_Bool_Exp = {
  _and?: InputMaybe<Array<Executor_Bool_Exp>>;
  _not?: InputMaybe<Executor_Bool_Exp>;
  _or?: InputMaybe<Array<Executor_Bool_Exp>>;
  deployedAt?: InputMaybe<Numeric_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  owner?: InputMaybe<String_Comparison_Exp>;
  positions?: InputMaybe<Position_Bool_Exp>;
  predictions?: InputMaybe<Prediction_Bool_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "Executor". */
export type Executor_Order_By = {
  deployedAt?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  owner?: InputMaybe<Order_By>;
  positions_aggregate?: InputMaybe<Position_Aggregate_Order_By>;
  predictions_aggregate?: InputMaybe<Prediction_Aggregate_Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** select columns of table "Executor" */
export enum Executor_Select_Column {
  /** column name */
  DeployedAt = 'deployedAt',
  /** column name */
  Id = 'id',
  /** column name */
  Owner = 'owner',
  /** column name */
  TransactionHash = 'transactionHash'
}

/** Streaming cursor of the table "Executor" */
export type Executor_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Executor_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Executor_Stream_Cursor_Value_Input = {
  deployedAt?: InputMaybe<Scalars['numeric']['input']>;
  /** executor address */
  id?: InputMaybe<Scalars['String']['input']>;
  owner?: InputMaybe<Scalars['String']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
};

/** Boolean expression to compare columns of type "Float". All fields are combined with logical 'AND'. */
export type Float_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['Float']['input']>;
  _gt?: InputMaybe<Scalars['Float']['input']>;
  _gte?: InputMaybe<Scalars['Float']['input']>;
  _in?: InputMaybe<Array<Scalars['Float']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['Float']['input']>;
  _lte?: InputMaybe<Scalars['Float']['input']>;
  _neq?: InputMaybe<Scalars['Float']['input']>;
  _nin?: InputMaybe<Array<Scalars['Float']['input']>>;
};

/**
 * One trade wallet's prediction transactions across one group's sessions, joined while each comes within 5 blocks of
 * the previous one and trades a session the entry does not hold yet (src/utils/groupPrediction.ts).
 */
export type GroupPrediction = {
  __typename?: 'GroupPrediction';
  /** the first and the last joined transaction's block */
  blockNumber: Scalars['numeric']['output'];
  /** An object relationship */
  executor?: Maybe<Executor>;
  executor_id: Scalars['String']['output'];
  /** An object relationship */
  group?: Maybe<SessionGroup>;
  group_id: Scalars['String']['output'];
  /** group-executor-first transactionHash */
  id: Scalars['String']['output'];
  lastBlock: Scalars['numeric']['output'];
  /** An array relationship */
  predictions: Array<Prediction>;
  /** the sessions held and the transactions joined, in the order they came */
  sessions: Array<Scalars['String']['output']>;
  timestamp: Scalars['numeric']['output'];
  transactionHashes: Array<Scalars['String']['output']>;
};


/**
 * One trade wallet's prediction transactions across one group's sessions, joined while each comes within 5 blocks of
 * the previous one and trades a session the entry does not hold yet (src/utils/groupPrediction.ts).
 */
export type GroupPredictionPredictionsArgs = {
  distinct_on?: InputMaybe<Array<Prediction_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Prediction_Order_By>>;
  where?: InputMaybe<Prediction_Bool_Exp>;
};

/** The entry a trade wallet's next prediction transaction in a group may join. */
export type GroupPredictionCursor = {
  __typename?: 'GroupPredictionCursor';
  /** An object relationship */
  current?: Maybe<GroupPrediction>;
  current_id: Scalars['String']['output'];
  /** group-executor */
  id: Scalars['String']['output'];
};

/** Boolean expression to filter rows from the table "GroupPredictionCursor". All fields are combined with a logical 'AND'. */
export type GroupPredictionCursor_Bool_Exp = {
  _and?: InputMaybe<Array<GroupPredictionCursor_Bool_Exp>>;
  _not?: InputMaybe<GroupPredictionCursor_Bool_Exp>;
  _or?: InputMaybe<Array<GroupPredictionCursor_Bool_Exp>>;
  current?: InputMaybe<GroupPrediction_Bool_Exp>;
  current_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "GroupPredictionCursor". */
export type GroupPredictionCursor_Order_By = {
  current?: InputMaybe<GroupPrediction_Order_By>;
  current_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
};

/** select columns of table "GroupPredictionCursor" */
export enum GroupPredictionCursor_Select_Column {
  /** column name */
  CurrentId = 'current_id',
  /** column name */
  Id = 'id'
}

/** Streaming cursor of the table "GroupPredictionCursor" */
export type GroupPredictionCursor_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: GroupPredictionCursor_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type GroupPredictionCursor_Stream_Cursor_Value_Input = {
  current_id?: InputMaybe<Scalars['String']['input']>;
  /** group-executor */
  id?: InputMaybe<Scalars['String']['input']>;
};

/** Boolean expression to filter rows from the table "GroupPrediction". All fields are combined with a logical 'AND'. */
export type GroupPrediction_Bool_Exp = {
  _and?: InputMaybe<Array<GroupPrediction_Bool_Exp>>;
  _not?: InputMaybe<GroupPrediction_Bool_Exp>;
  _or?: InputMaybe<Array<GroupPrediction_Bool_Exp>>;
  blockNumber?: InputMaybe<Numeric_Comparison_Exp>;
  executor?: InputMaybe<Executor_Bool_Exp>;
  executor_id?: InputMaybe<String_Comparison_Exp>;
  group?: InputMaybe<SessionGroup_Bool_Exp>;
  group_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  lastBlock?: InputMaybe<Numeric_Comparison_Exp>;
  predictions?: InputMaybe<Prediction_Bool_Exp>;
  sessions?: InputMaybe<String_Array_Comparison_Exp>;
  timestamp?: InputMaybe<Numeric_Comparison_Exp>;
  transactionHashes?: InputMaybe<String_Array_Comparison_Exp>;
};

/** Ordering options when selecting data from "GroupPrediction". */
export type GroupPrediction_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  executor?: InputMaybe<Executor_Order_By>;
  executor_id?: InputMaybe<Order_By>;
  group?: InputMaybe<SessionGroup_Order_By>;
  group_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  lastBlock?: InputMaybe<Order_By>;
  predictions_aggregate?: InputMaybe<Prediction_Aggregate_Order_By>;
  sessions?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHashes?: InputMaybe<Order_By>;
};

/** select columns of table "GroupPrediction" */
export enum GroupPrediction_Select_Column {
  /** column name */
  BlockNumber = 'blockNumber',
  /** column name */
  ExecutorId = 'executor_id',
  /** column name */
  GroupId = 'group_id',
  /** column name */
  Id = 'id',
  /** column name */
  LastBlock = 'lastBlock',
  /** column name */
  Sessions = 'sessions',
  /** column name */
  Timestamp = 'timestamp',
  /** column name */
  TransactionHashes = 'transactionHashes'
}

/** Streaming cursor of the table "GroupPrediction" */
export type GroupPrediction_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: GroupPrediction_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type GroupPrediction_Stream_Cursor_Value_Input = {
  /** the first and the last joined transaction's block */
  blockNumber?: InputMaybe<Scalars['numeric']['input']>;
  executor_id?: InputMaybe<Scalars['String']['input']>;
  group_id?: InputMaybe<Scalars['String']['input']>;
  /** group-executor-first transactionHash */
  id?: InputMaybe<Scalars['String']['input']>;
  lastBlock?: InputMaybe<Scalars['numeric']['input']>;
  /** the sessions held and the transactions joined, in the order they came */
  sessions?: InputMaybe<Array<Scalars['String']['input']>>;
  timestamp?: InputMaybe<Scalars['numeric']['input']>;
  transactionHashes?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** Boolean expression to compare columns of type "Int". All fields are combined with logical 'AND'. */
export type Int_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['Int']['input']>;
  _gt?: InputMaybe<Scalars['Int']['input']>;
  _gte?: InputMaybe<Scalars['Int']['input']>;
  _in?: InputMaybe<Array<Scalars['Int']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['Int']['input']>;
  _lte?: InputMaybe<Scalars['Int']['input']>;
  _neq?: InputMaybe<Scalars['Int']['input']>;
  _nin?: InputMaybe<Array<Scalars['Int']['input']>>;
};

/** A Seer market's ConditionalTokens condition. Markets that ask the same question share one. */
export type MarketCondition = {
  __typename?: 'MarketCondition';
  conditionId: Scalars['String']['output'];
  /** market address */
  id: Scalars['String']['output'];
  /** from ConditionResolution, one per outcome slot; empty until the condition resolves */
  payoutNumerators: Array<Scalars['String']['output']>;
};

/** Boolean expression to filter rows from the table "MarketCondition". All fields are combined with a logical 'AND'. */
export type MarketCondition_Bool_Exp = {
  _and?: InputMaybe<Array<MarketCondition_Bool_Exp>>;
  _not?: InputMaybe<MarketCondition_Bool_Exp>;
  _or?: InputMaybe<Array<MarketCondition_Bool_Exp>>;
  conditionId?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  payoutNumerators?: InputMaybe<String_Array_Comparison_Exp>;
};

/** Ordering options when selecting data from "MarketCondition". */
export type MarketCondition_Order_By = {
  conditionId?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  payoutNumerators?: InputMaybe<Order_By>;
};

/** select columns of table "MarketCondition" */
export enum MarketCondition_Select_Column {
  /** column name */
  ConditionId = 'conditionId',
  /** column name */
  Id = 'id',
  /** column name */
  PayoutNumerators = 'payoutNumerators'
}

/** Streaming cursor of the table "MarketCondition" */
export type MarketCondition_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: MarketCondition_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type MarketCondition_Stream_Cursor_Value_Input = {
  conditionId?: InputMaybe<Scalars['String']['input']>;
  /** market address */
  id?: InputMaybe<Scalars['String']['input']>;
  /** from ConditionResolution, one per outcome slot; empty until the condition resolves */
  payoutNumerators?: InputMaybe<Array<Scalars['String']['input']>>;
};

/**
 * One parent outcome token of one session, the parent's INVALID included. Seer gives parents that ask the same question
 * the same tokens, so one token can have a row per session.
 */
export type ParentOutcomeToken = {
  __typename?: 'ParentOutcomeToken';
  /** session-token */
  id: Scalars['String']['output'];
  invalid: Scalars['Boolean']['output'];
  /** the parent's INVALID is the session's outcomeCount */
  parentOutcomeIndex: Scalars['numeric']['output'];
  /** An object relationship */
  session?: Maybe<Session>;
  session_id: Scalars['String']['output'];
  token: Scalars['String']['output'];
};

/** Boolean expression to filter rows from the table "ParentOutcomeToken". All fields are combined with a logical 'AND'. */
export type ParentOutcomeToken_Bool_Exp = {
  _and?: InputMaybe<Array<ParentOutcomeToken_Bool_Exp>>;
  _not?: InputMaybe<ParentOutcomeToken_Bool_Exp>;
  _or?: InputMaybe<Array<ParentOutcomeToken_Bool_Exp>>;
  id?: InputMaybe<String_Comparison_Exp>;
  invalid?: InputMaybe<Boolean_Comparison_Exp>;
  parentOutcomeIndex?: InputMaybe<Numeric_Comparison_Exp>;
  session?: InputMaybe<Session_Bool_Exp>;
  session_id?: InputMaybe<String_Comparison_Exp>;
  token?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "ParentOutcomeToken". */
export type ParentOutcomeToken_Order_By = {
  id?: InputMaybe<Order_By>;
  invalid?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  session?: InputMaybe<Session_Order_By>;
  session_id?: InputMaybe<Order_By>;
  token?: InputMaybe<Order_By>;
};

/** select columns of table "ParentOutcomeToken" */
export enum ParentOutcomeToken_Select_Column {
  /** column name */
  Id = 'id',
  /** column name */
  Invalid = 'invalid',
  /** column name */
  ParentOutcomeIndex = 'parentOutcomeIndex',
  /** column name */
  SessionId = 'session_id',
  /** column name */
  Token = 'token'
}

/** Streaming cursor of the table "ParentOutcomeToken" */
export type ParentOutcomeToken_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: ParentOutcomeToken_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type ParentOutcomeToken_Stream_Cursor_Value_Input = {
  /** session-token */
  id?: InputMaybe<Scalars['String']['input']>;
  invalid?: InputMaybe<Scalars['Boolean']['input']>;
  /** the parent's INVALID is the session's outcomeCount */
  parentOutcomeIndex?: InputMaybe<Scalars['numeric']['input']>;
  session_id?: InputMaybe<Scalars['String']['input']>;
  token?: InputMaybe<Scalars['String']['input']>;
};

/** An Algebra pool trading one side of a child market. */
export type Pool = {
  __typename?: 'Pool';
  /** An object relationship */
  childMarket?: Maybe<ChildMarket>;
  childMarket_id: Scalars['String']['output'];
  /** pool address */
  id: Scalars['String']['output'];
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity: Scalars['numeric']['output'];
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex: Scalars['Int']['output'];
  /** whether the outcome token is token0 */
  outcomeIsToken0: Scalars['Boolean']['output'];
  outcomeToken: Scalars['String']['output'];
  /** sqrt price the pool was last left at, X96 */
  price: Scalars['numeric']['output'];
  /** An array relationship */
  swaps: Array<Swap>;
  tick: Scalars['Int']['output'];
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: Maybe<Scalars['numeric']['output']>;
  underlyingToken: Scalars['String']['output'];
  updatedAt: Scalars['numeric']['output'];
  /** lifetime absolute amount swapped either way */
  volumeOutcome: Scalars['numeric']['output'];
  volumeUnderlying: Scalars['numeric']['output'];
};


/** An Algebra pool trading one side of a child market. */
export type PoolSwapsArgs = {
  distinct_on?: InputMaybe<Array<Swap_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Swap_Order_By>>;
  where?: InputMaybe<Swap_Bool_Exp>;
};

/** A pool's Burn in a transaction: the pool's tokens reaching a trade wallet later in it are a liquidity withdrawal. */
export type PoolWithdrawal = {
  __typename?: 'PoolWithdrawal';
  /** transactionHash-pool */
  id: Scalars['String']['output'];
};

/** Boolean expression to filter rows from the table "PoolWithdrawal". All fields are combined with a logical 'AND'. */
export type PoolWithdrawal_Bool_Exp = {
  _and?: InputMaybe<Array<PoolWithdrawal_Bool_Exp>>;
  _not?: InputMaybe<PoolWithdrawal_Bool_Exp>;
  _or?: InputMaybe<Array<PoolWithdrawal_Bool_Exp>>;
  id?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "PoolWithdrawal". */
export type PoolWithdrawal_Order_By = {
  id?: InputMaybe<Order_By>;
};

/** select columns of table "PoolWithdrawal" */
export enum PoolWithdrawal_Select_Column {
  /** column name */
  Id = 'id'
}

/** Streaming cursor of the table "PoolWithdrawal" */
export type PoolWithdrawal_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: PoolWithdrawal_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type PoolWithdrawal_Stream_Cursor_Value_Input = {
  /** transactionHash-pool */
  id?: InputMaybe<Scalars['String']['input']>;
};

/** order by aggregate values of table "Pool" */
export type Pool_Aggregate_Order_By = {
  avg?: InputMaybe<Pool_Avg_Order_By>;
  count?: InputMaybe<Order_By>;
  max?: InputMaybe<Pool_Max_Order_By>;
  min?: InputMaybe<Pool_Min_Order_By>;
  stddev?: InputMaybe<Pool_Stddev_Order_By>;
  stddev_pop?: InputMaybe<Pool_Stddev_Pop_Order_By>;
  stddev_samp?: InputMaybe<Pool_Stddev_Samp_Order_By>;
  sum?: InputMaybe<Pool_Sum_Order_By>;
  var_pop?: InputMaybe<Pool_Var_Pop_Order_By>;
  var_samp?: InputMaybe<Pool_Var_Samp_Order_By>;
  variance?: InputMaybe<Pool_Variance_Order_By>;
};

/** order by avg() on columns of table "Pool" */
export type Pool_Avg_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** Boolean expression to filter rows from the table "Pool". All fields are combined with a logical 'AND'. */
export type Pool_Bool_Exp = {
  _and?: InputMaybe<Array<Pool_Bool_Exp>>;
  _not?: InputMaybe<Pool_Bool_Exp>;
  _or?: InputMaybe<Array<Pool_Bool_Exp>>;
  childMarket?: InputMaybe<ChildMarket_Bool_Exp>;
  childMarket_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  liquidity?: InputMaybe<Numeric_Comparison_Exp>;
  outcomeIndex?: InputMaybe<Int_Comparison_Exp>;
  outcomeIsToken0?: InputMaybe<Boolean_Comparison_Exp>;
  outcomeToken?: InputMaybe<String_Comparison_Exp>;
  price?: InputMaybe<Numeric_Comparison_Exp>;
  swaps?: InputMaybe<Swap_Bool_Exp>;
  tick?: InputMaybe<Int_Comparison_Exp>;
  underlyingPerOutcome?: InputMaybe<Numeric_Comparison_Exp>;
  underlyingToken?: InputMaybe<String_Comparison_Exp>;
  updatedAt?: InputMaybe<Numeric_Comparison_Exp>;
  volumeOutcome?: InputMaybe<Numeric_Comparison_Exp>;
  volumeUnderlying?: InputMaybe<Numeric_Comparison_Exp>;
};

/** order by max() on columns of table "Pool" */
export type Pool_Max_Order_By = {
  childMarket_id?: InputMaybe<Order_By>;
  /** pool address */
  id?: InputMaybe<Order_By>;
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  outcomeToken?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  underlyingToken?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** order by min() on columns of table "Pool" */
export type Pool_Min_Order_By = {
  childMarket_id?: InputMaybe<Order_By>;
  /** pool address */
  id?: InputMaybe<Order_By>;
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  outcomeToken?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  underlyingToken?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** Ordering options when selecting data from "Pool". */
export type Pool_Order_By = {
  childMarket?: InputMaybe<ChildMarket_Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  liquidity?: InputMaybe<Order_By>;
  outcomeIndex?: InputMaybe<Order_By>;
  outcomeIsToken0?: InputMaybe<Order_By>;
  outcomeToken?: InputMaybe<Order_By>;
  price?: InputMaybe<Order_By>;
  swaps_aggregate?: InputMaybe<Swap_Aggregate_Order_By>;
  tick?: InputMaybe<Order_By>;
  underlyingPerOutcome?: InputMaybe<Order_By>;
  underlyingToken?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** select columns of table "Pool" */
export enum Pool_Select_Column {
  /** column name */
  ChildMarketId = 'childMarket_id',
  /** column name */
  Id = 'id',
  /** column name */
  Liquidity = 'liquidity',
  /** column name */
  OutcomeIndex = 'outcomeIndex',
  /** column name */
  OutcomeIsToken0 = 'outcomeIsToken0',
  /** column name */
  OutcomeToken = 'outcomeToken',
  /** column name */
  Price = 'price',
  /** column name */
  Tick = 'tick',
  /** column name */
  UnderlyingPerOutcome = 'underlyingPerOutcome',
  /** column name */
  UnderlyingToken = 'underlyingToken',
  /** column name */
  UpdatedAt = 'updatedAt',
  /** column name */
  VolumeOutcome = 'volumeOutcome',
  /** column name */
  VolumeUnderlying = 'volumeUnderlying'
}

/** order by stddev() on columns of table "Pool" */
export type Pool_Stddev_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** order by stddev_pop() on columns of table "Pool" */
export type Pool_Stddev_Pop_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** order by stddev_samp() on columns of table "Pool" */
export type Pool_Stddev_Samp_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** Streaming cursor of the table "Pool" */
export type Pool_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Pool_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Pool_Stream_Cursor_Value_Input = {
  childMarket_id?: InputMaybe<Scalars['String']['input']>;
  /** pool address */
  id?: InputMaybe<Scalars['String']['input']>;
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Scalars['numeric']['input']>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Scalars['Int']['input']>;
  /** whether the outcome token is token0 */
  outcomeIsToken0?: InputMaybe<Scalars['Boolean']['input']>;
  outcomeToken?: InputMaybe<Scalars['String']['input']>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Scalars['numeric']['input']>;
  tick?: InputMaybe<Scalars['Int']['input']>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Scalars['numeric']['input']>;
  underlyingToken?: InputMaybe<Scalars['String']['input']>;
  updatedAt?: InputMaybe<Scalars['numeric']['input']>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Scalars['numeric']['input']>;
  volumeUnderlying?: InputMaybe<Scalars['numeric']['input']>;
};

/** order by sum() on columns of table "Pool" */
export type Pool_Sum_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** order by var_pop() on columns of table "Pool" */
export type Pool_Var_Pop_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** order by var_samp() on columns of table "Pool" */
export type Pool_Var_Samp_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** order by variance() on columns of table "Pool" */
export type Pool_Variance_Order_By = {
  /** the in-range concentrated liquidity L, as the pool's liquidity() reads it: set by each swap, moved by mints and burns around the pool's tick */
  liquidity?: InputMaybe<Order_By>;
  /** which side of the market this pool trades: 0 is DOWN, 1 is UP */
  outcomeIndex?: InputMaybe<Order_By>;
  /** sqrt price the pool was last left at, X96 */
  price?: InputMaybe<Order_By>;
  tick?: InputMaybe<Order_By>;
  /** the actual price: underlying per whole outcome token, 1e18-scaled; null until the pool prices */
  underlyingPerOutcome?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
  /** lifetime absolute amount swapped either way */
  volumeOutcome?: InputMaybe<Order_By>;
  volumeUnderlying?: InputMaybe<Order_By>;
};

/** An executor's running balance of one token, summed off its transfers. Prediction rows copy their balances from here. */
export type Position = {
  __typename?: 'Position';
  balance: Scalars['numeric']['output'];
  /** An object relationship */
  executor?: Maybe<Executor>;
  executor_id: Scalars['String']['output'];
  /** executor-token */
  id: Scalars['String']['output'];
  token: Scalars['String']['output'];
  updatedAt: Scalars['numeric']['output'];
};

/** order by aggregate values of table "Position" */
export type Position_Aggregate_Order_By = {
  avg?: InputMaybe<Position_Avg_Order_By>;
  count?: InputMaybe<Order_By>;
  max?: InputMaybe<Position_Max_Order_By>;
  min?: InputMaybe<Position_Min_Order_By>;
  stddev?: InputMaybe<Position_Stddev_Order_By>;
  stddev_pop?: InputMaybe<Position_Stddev_Pop_Order_By>;
  stddev_samp?: InputMaybe<Position_Stddev_Samp_Order_By>;
  sum?: InputMaybe<Position_Sum_Order_By>;
  var_pop?: InputMaybe<Position_Var_Pop_Order_By>;
  var_samp?: InputMaybe<Position_Var_Samp_Order_By>;
  variance?: InputMaybe<Position_Variance_Order_By>;
};

/** order by avg() on columns of table "Position" */
export type Position_Avg_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** Boolean expression to filter rows from the table "Position". All fields are combined with a logical 'AND'. */
export type Position_Bool_Exp = {
  _and?: InputMaybe<Array<Position_Bool_Exp>>;
  _not?: InputMaybe<Position_Bool_Exp>;
  _or?: InputMaybe<Array<Position_Bool_Exp>>;
  balance?: InputMaybe<Numeric_Comparison_Exp>;
  executor?: InputMaybe<Executor_Bool_Exp>;
  executor_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  token?: InputMaybe<String_Comparison_Exp>;
  updatedAt?: InputMaybe<Numeric_Comparison_Exp>;
};

/** order by max() on columns of table "Position" */
export type Position_Max_Order_By = {
  balance?: InputMaybe<Order_By>;
  executor_id?: InputMaybe<Order_By>;
  /** executor-token */
  id?: InputMaybe<Order_By>;
  token?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** order by min() on columns of table "Position" */
export type Position_Min_Order_By = {
  balance?: InputMaybe<Order_By>;
  executor_id?: InputMaybe<Order_By>;
  /** executor-token */
  id?: InputMaybe<Order_By>;
  token?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** Ordering options when selecting data from "Position". */
export type Position_Order_By = {
  balance?: InputMaybe<Order_By>;
  executor?: InputMaybe<Executor_Order_By>;
  executor_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  token?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** select columns of table "Position" */
export enum Position_Select_Column {
  /** column name */
  Balance = 'balance',
  /** column name */
  ExecutorId = 'executor_id',
  /** column name */
  Id = 'id',
  /** column name */
  Token = 'token',
  /** column name */
  UpdatedAt = 'updatedAt'
}

/** order by stddev() on columns of table "Position" */
export type Position_Stddev_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** order by stddev_pop() on columns of table "Position" */
export type Position_Stddev_Pop_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** order by stddev_samp() on columns of table "Position" */
export type Position_Stddev_Samp_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** Streaming cursor of the table "Position" */
export type Position_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Position_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Position_Stream_Cursor_Value_Input = {
  balance?: InputMaybe<Scalars['numeric']['input']>;
  executor_id?: InputMaybe<Scalars['String']['input']>;
  /** executor-token */
  id?: InputMaybe<Scalars['String']['input']>;
  token?: InputMaybe<Scalars['String']['input']>;
  updatedAt?: InputMaybe<Scalars['numeric']['input']>;
};

/** order by sum() on columns of table "Position" */
export type Position_Sum_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** order by var_pop() on columns of table "Position" */
export type Position_Var_Pop_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** order by var_samp() on columns of table "Position" */
export type Position_Var_Samp_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** order by variance() on columns of table "Position" */
export type Position_Variance_Order_By = {
  balance?: InputMaybe<Order_By>;
  updatedAt?: InputMaybe<Order_By>;
};

/** An executor's net trading in one child market within one transaction. */
export type Prediction = {
  __typename?: 'Prediction';
  blockNumber: Scalars['numeric']['output'];
  /** An object relationship */
  childMarket?: Maybe<ChildMarket>;
  childMarket_id: Scalars['String']['output'];
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: Maybe<Scalars['numeric']['output']>;
  downBalance: Scalars['numeric']['output'];
  downDelta: Scalars['numeric']['output'];
  downPriceAfter?: Maybe<Scalars['numeric']['output']>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: Maybe<Scalars['numeric']['output']>;
  downSwapTokens: Scalars['numeric']['output'];
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying: Scalars['numeric']['output'];
  /** An object relationship */
  executor?: Maybe<Executor>;
  executor_id: Scalars['String']['output'];
  /** An object relationship */
  groupPrediction?: Maybe<GroupPrediction>;
  /** set where the market's session is in a group when the row is created */
  groupPrediction_id?: Maybe<Scalars['String']['output']>;
  /** transactionHash-executor-childMarket */
  id: Scalars['String']['output'];
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: Maybe<Scalars['numeric']['output']>;
  timestamp: Scalars['numeric']['output'];
  transactionHash: Scalars['String']['output'];
  /** the executor's balances once the transaction settled */
  underlyingBalance: Scalars['numeric']['output'];
  /** signed net movement over the whole transaction */
  underlyingDelta: Scalars['numeric']['output'];
  upAvgPrice?: Maybe<Scalars['numeric']['output']>;
  upBalance: Scalars['numeric']['output'];
  upDelta: Scalars['numeric']['output'];
  upPriceAfter?: Maybe<Scalars['numeric']['output']>;
  upPriceBefore?: Maybe<Scalars['numeric']['output']>;
  upSwapTokens: Scalars['numeric']['output'];
  upSwapUnderlying: Scalars['numeric']['output'];
};

/** order by aggregate values of table "Prediction" */
export type Prediction_Aggregate_Order_By = {
  avg?: InputMaybe<Prediction_Avg_Order_By>;
  count?: InputMaybe<Order_By>;
  max?: InputMaybe<Prediction_Max_Order_By>;
  min?: InputMaybe<Prediction_Min_Order_By>;
  stddev?: InputMaybe<Prediction_Stddev_Order_By>;
  stddev_pop?: InputMaybe<Prediction_Stddev_Pop_Order_By>;
  stddev_samp?: InputMaybe<Prediction_Stddev_Samp_Order_By>;
  sum?: InputMaybe<Prediction_Sum_Order_By>;
  var_pop?: InputMaybe<Prediction_Var_Pop_Order_By>;
  var_samp?: InputMaybe<Prediction_Var_Samp_Order_By>;
  variance?: InputMaybe<Prediction_Variance_Order_By>;
};

/** order by avg() on columns of table "Prediction" */
export type Prediction_Avg_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** Boolean expression to filter rows from the table "Prediction". All fields are combined with a logical 'AND'. */
export type Prediction_Bool_Exp = {
  _and?: InputMaybe<Array<Prediction_Bool_Exp>>;
  _not?: InputMaybe<Prediction_Bool_Exp>;
  _or?: InputMaybe<Array<Prediction_Bool_Exp>>;
  blockNumber?: InputMaybe<Numeric_Comparison_Exp>;
  childMarket?: InputMaybe<ChildMarket_Bool_Exp>;
  childMarket_id?: InputMaybe<String_Comparison_Exp>;
  downAvgPrice?: InputMaybe<Numeric_Comparison_Exp>;
  downBalance?: InputMaybe<Numeric_Comparison_Exp>;
  downDelta?: InputMaybe<Numeric_Comparison_Exp>;
  downPriceAfter?: InputMaybe<Numeric_Comparison_Exp>;
  downPriceBefore?: InputMaybe<Numeric_Comparison_Exp>;
  downSwapTokens?: InputMaybe<Numeric_Comparison_Exp>;
  downSwapUnderlying?: InputMaybe<Numeric_Comparison_Exp>;
  executor?: InputMaybe<Executor_Bool_Exp>;
  executor_id?: InputMaybe<String_Comparison_Exp>;
  groupPrediction?: InputMaybe<GroupPrediction_Bool_Exp>;
  groupPrediction_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  impliedPrediction?: InputMaybe<Numeric_Comparison_Exp>;
  timestamp?: InputMaybe<Numeric_Comparison_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
  underlyingBalance?: InputMaybe<Numeric_Comparison_Exp>;
  underlyingDelta?: InputMaybe<Numeric_Comparison_Exp>;
  upAvgPrice?: InputMaybe<Numeric_Comparison_Exp>;
  upBalance?: InputMaybe<Numeric_Comparison_Exp>;
  upDelta?: InputMaybe<Numeric_Comparison_Exp>;
  upPriceAfter?: InputMaybe<Numeric_Comparison_Exp>;
  upPriceBefore?: InputMaybe<Numeric_Comparison_Exp>;
  upSwapTokens?: InputMaybe<Numeric_Comparison_Exp>;
  upSwapUnderlying?: InputMaybe<Numeric_Comparison_Exp>;
};

/** order by max() on columns of table "Prediction" */
export type Prediction_Max_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  executor_id?: InputMaybe<Order_By>;
  /** set where the market's session is in a group when the row is created */
  groupPrediction_id?: InputMaybe<Order_By>;
  /** transactionHash-executor-childMarket */
  id?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** order by min() on columns of table "Prediction" */
export type Prediction_Min_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  executor_id?: InputMaybe<Order_By>;
  /** set where the market's session is in a group when the row is created */
  groupPrediction_id?: InputMaybe<Order_By>;
  /** transactionHash-executor-childMarket */
  id?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** Ordering options when selecting data from "Prediction". */
export type Prediction_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  childMarket?: InputMaybe<ChildMarket_Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  downSwapUnderlying?: InputMaybe<Order_By>;
  executor?: InputMaybe<Executor_Order_By>;
  executor_id?: InputMaybe<Order_By>;
  groupPrediction?: InputMaybe<GroupPrediction_Order_By>;
  groupPrediction_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  underlyingBalance?: InputMaybe<Order_By>;
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** select columns of table "Prediction" */
export enum Prediction_Select_Column {
  /** column name */
  BlockNumber = 'blockNumber',
  /** column name */
  ChildMarketId = 'childMarket_id',
  /** column name */
  DownAvgPrice = 'downAvgPrice',
  /** column name */
  DownBalance = 'downBalance',
  /** column name */
  DownDelta = 'downDelta',
  /** column name */
  DownPriceAfter = 'downPriceAfter',
  /** column name */
  DownPriceBefore = 'downPriceBefore',
  /** column name */
  DownSwapTokens = 'downSwapTokens',
  /** column name */
  DownSwapUnderlying = 'downSwapUnderlying',
  /** column name */
  ExecutorId = 'executor_id',
  /** column name */
  GroupPredictionId = 'groupPrediction_id',
  /** column name */
  Id = 'id',
  /** column name */
  ImpliedPrediction = 'impliedPrediction',
  /** column name */
  Timestamp = 'timestamp',
  /** column name */
  TransactionHash = 'transactionHash',
  /** column name */
  UnderlyingBalance = 'underlyingBalance',
  /** column name */
  UnderlyingDelta = 'underlyingDelta',
  /** column name */
  UpAvgPrice = 'upAvgPrice',
  /** column name */
  UpBalance = 'upBalance',
  /** column name */
  UpDelta = 'upDelta',
  /** column name */
  UpPriceAfter = 'upPriceAfter',
  /** column name */
  UpPriceBefore = 'upPriceBefore',
  /** column name */
  UpSwapTokens = 'upSwapTokens',
  /** column name */
  UpSwapUnderlying = 'upSwapUnderlying'
}

/** order by stddev() on columns of table "Prediction" */
export type Prediction_Stddev_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** order by stddev_pop() on columns of table "Prediction" */
export type Prediction_Stddev_Pop_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** order by stddev_samp() on columns of table "Prediction" */
export type Prediction_Stddev_Samp_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** Streaming cursor of the table "Prediction" */
export type Prediction_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Prediction_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Prediction_Stream_Cursor_Value_Input = {
  blockNumber?: InputMaybe<Scalars['numeric']['input']>;
  childMarket_id?: InputMaybe<Scalars['String']['input']>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Scalars['numeric']['input']>;
  downBalance?: InputMaybe<Scalars['numeric']['input']>;
  downDelta?: InputMaybe<Scalars['numeric']['input']>;
  downPriceAfter?: InputMaybe<Scalars['numeric']['input']>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Scalars['numeric']['input']>;
  downSwapTokens?: InputMaybe<Scalars['numeric']['input']>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Scalars['numeric']['input']>;
  executor_id?: InputMaybe<Scalars['String']['input']>;
  /** set where the market's session is in a group when the row is created */
  groupPrediction_id?: InputMaybe<Scalars['String']['input']>;
  /** transactionHash-executor-childMarket */
  id?: InputMaybe<Scalars['String']['input']>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Scalars['numeric']['input']>;
  timestamp?: InputMaybe<Scalars['numeric']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Scalars['numeric']['input']>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Scalars['numeric']['input']>;
  upAvgPrice?: InputMaybe<Scalars['numeric']['input']>;
  upBalance?: InputMaybe<Scalars['numeric']['input']>;
  upDelta?: InputMaybe<Scalars['numeric']['input']>;
  upPriceAfter?: InputMaybe<Scalars['numeric']['input']>;
  upPriceBefore?: InputMaybe<Scalars['numeric']['input']>;
  upSwapTokens?: InputMaybe<Scalars['numeric']['input']>;
  upSwapUnderlying?: InputMaybe<Scalars['numeric']['input']>;
};

/** order by sum() on columns of table "Prediction" */
export type Prediction_Sum_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** order by var_pop() on columns of table "Prediction" */
export type Prediction_Var_Pop_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** order by var_samp() on columns of table "Prediction" */
export type Prediction_Var_Samp_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** order by variance() on columns of table "Prediction" */
export type Prediction_Variance_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  /** underlying paid per whole token averaged over the transaction, 1e18-scaled */
  downAvgPrice?: InputMaybe<Order_By>;
  downBalance?: InputMaybe<Order_By>;
  downDelta?: InputMaybe<Order_By>;
  downPriceAfter?: InputMaybe<Order_By>;
  /** actual pool prices (underlying per whole token, 1e18-scaled, not sqrt) as the transaction first moved the market's tokens and as it left the pool */
  downPriceBefore?: InputMaybe<Order_By>;
  downSwapTokens?: InputMaybe<Order_By>;
  /** totals over every swap on that side in the transaction */
  downSwapUnderlying?: InputMaybe<Order_By>;
  /** the forecast the executed prices imply, not the target the user stated; on lowerBound/upperBound's scale */
  impliedPrediction?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  /** the executor's balances once the transaction settled */
  underlyingBalance?: InputMaybe<Order_By>;
  /** signed net movement over the whole transaction */
  underlyingDelta?: InputMaybe<Order_By>;
  upAvgPrice?: InputMaybe<Order_By>;
  upBalance?: InputMaybe<Order_By>;
  upDelta?: InputMaybe<Order_By>;
  upPriceAfter?: InputMaybe<Order_By>;
  upPriceBefore?: InputMaybe<Order_By>;
  upSwapTokens?: InputMaybe<Order_By>;
  upSwapUnderlying?: InputMaybe<Order_By>;
};

/** One account's redeem of one market's tokens for sDAI, in one transaction. */
export type Redeem = {
  __typename?: 'Redeem';
  /** the trade wallet or connected wallet that held the redeemed tokens, lowercase */
  account: Scalars['String']['output'];
  blockNumber: Scalars['numeric']['output'];
  /** An object relationship */
  childMarket?: Maybe<ChildMarket>;
  /** the child market redeemed through the conditional router; null for parent outcome tokens redeemed through Seer's router */
  childMarket_id?: Maybe<Scalars['String']['output']>;
  id: Scalars['String']['output'];
  /** the parent outcome the redeemed tokens belong to; the parent's INVALID is outcomeCount */
  parentOutcomeIndex: Scalars['numeric']['output'];
  /** sDAI paid to the account, base units */
  payout: Scalars['numeric']['output'];
  /** An object relationship */
  session?: Maybe<Session>;
  session_id: Scalars['String']['output'];
  timestamp: Scalars['numeric']['output'];
  transactionHash: Scalars['String']['output'];
};

/** A session token an account sent one of Seer's routers, waiting for what the router sends back in the same transaction. */
export type RedeemPull = {
  __typename?: 'RedeemPull';
  account: Scalars['String']['output'];
  amount: Scalars['numeric']['output'];
  /** transactionHash-logIndex-account */
  id: Scalars['String']['output'];
  logIndex: Scalars['Int']['output'];
  router: Scalars['String']['output'];
  token: Scalars['String']['output'];
  transactionHash: Scalars['String']['output'];
};

/** Boolean expression to filter rows from the table "RedeemPull". All fields are combined with a logical 'AND'. */
export type RedeemPull_Bool_Exp = {
  _and?: InputMaybe<Array<RedeemPull_Bool_Exp>>;
  _not?: InputMaybe<RedeemPull_Bool_Exp>;
  _or?: InputMaybe<Array<RedeemPull_Bool_Exp>>;
  account?: InputMaybe<String_Comparison_Exp>;
  amount?: InputMaybe<Numeric_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  logIndex?: InputMaybe<Int_Comparison_Exp>;
  router?: InputMaybe<String_Comparison_Exp>;
  token?: InputMaybe<String_Comparison_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "RedeemPull". */
export type RedeemPull_Order_By = {
  account?: InputMaybe<Order_By>;
  amount?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  router?: InputMaybe<Order_By>;
  token?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** select columns of table "RedeemPull" */
export enum RedeemPull_Select_Column {
  /** column name */
  Account = 'account',
  /** column name */
  Amount = 'amount',
  /** column name */
  Id = 'id',
  /** column name */
  LogIndex = 'logIndex',
  /** column name */
  Router = 'router',
  /** column name */
  Token = 'token',
  /** column name */
  TransactionHash = 'transactionHash'
}

/** Streaming cursor of the table "RedeemPull" */
export type RedeemPull_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: RedeemPull_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type RedeemPull_Stream_Cursor_Value_Input = {
  account?: InputMaybe<Scalars['String']['input']>;
  amount?: InputMaybe<Scalars['numeric']['input']>;
  /** transactionHash-logIndex-account */
  id?: InputMaybe<Scalars['String']['input']>;
  logIndex?: InputMaybe<Scalars['Int']['input']>;
  router?: InputMaybe<Scalars['String']['input']>;
  token?: InputMaybe<Scalars['String']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
};

/** Boolean expression to filter rows from the table "Redeem". All fields are combined with a logical 'AND'. */
export type Redeem_Bool_Exp = {
  _and?: InputMaybe<Array<Redeem_Bool_Exp>>;
  _not?: InputMaybe<Redeem_Bool_Exp>;
  _or?: InputMaybe<Array<Redeem_Bool_Exp>>;
  account?: InputMaybe<String_Comparison_Exp>;
  blockNumber?: InputMaybe<Numeric_Comparison_Exp>;
  childMarket?: InputMaybe<ChildMarket_Bool_Exp>;
  childMarket_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  parentOutcomeIndex?: InputMaybe<Numeric_Comparison_Exp>;
  payout?: InputMaybe<Numeric_Comparison_Exp>;
  session?: InputMaybe<Session_Bool_Exp>;
  session_id?: InputMaybe<String_Comparison_Exp>;
  timestamp?: InputMaybe<Numeric_Comparison_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "Redeem". */
export type Redeem_Order_By = {
  account?: InputMaybe<Order_By>;
  blockNumber?: InputMaybe<Order_By>;
  childMarket?: InputMaybe<ChildMarket_Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  parentOutcomeIndex?: InputMaybe<Order_By>;
  payout?: InputMaybe<Order_By>;
  session?: InputMaybe<Session_Order_By>;
  session_id?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** select columns of table "Redeem" */
export enum Redeem_Select_Column {
  /** column name */
  Account = 'account',
  /** column name */
  BlockNumber = 'blockNumber',
  /** column name */
  ChildMarketId = 'childMarket_id',
  /** column name */
  Id = 'id',
  /** column name */
  ParentOutcomeIndex = 'parentOutcomeIndex',
  /** column name */
  Payout = 'payout',
  /** column name */
  SessionId = 'session_id',
  /** column name */
  Timestamp = 'timestamp',
  /** column name */
  TransactionHash = 'transactionHash'
}

/** Streaming cursor of the table "Redeem" */
export type Redeem_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Redeem_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Redeem_Stream_Cursor_Value_Input = {
  /** the trade wallet or connected wallet that held the redeemed tokens, lowercase */
  account?: InputMaybe<Scalars['String']['input']>;
  blockNumber?: InputMaybe<Scalars['numeric']['input']>;
  /** the child market redeemed through the conditional router; null for parent outcome tokens redeemed through Seer's router */
  childMarket_id?: InputMaybe<Scalars['String']['input']>;
  id?: InputMaybe<Scalars['String']['input']>;
  /** the parent outcome the redeemed tokens belong to; the parent's INVALID is outcomeCount */
  parentOutcomeIndex?: InputMaybe<Scalars['numeric']['input']>;
  /** sDAI paid to the account, base units */
  payout?: InputMaybe<Scalars['numeric']['input']>;
  session_id?: InputMaybe<Scalars['String']['input']>;
  timestamp?: InputMaybe<Scalars['numeric']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
};

/** Every ConditionalTokens resolution, so a market noted after its condition resolved still gets its payouts. */
export type ResolvedCondition = {
  __typename?: 'ResolvedCondition';
  /** conditionId, lowercase */
  id: Scalars['String']['output'];
  payoutNumerators: Array<Scalars['String']['output']>;
};

/** Boolean expression to filter rows from the table "ResolvedCondition". All fields are combined with a logical 'AND'. */
export type ResolvedCondition_Bool_Exp = {
  _and?: InputMaybe<Array<ResolvedCondition_Bool_Exp>>;
  _not?: InputMaybe<ResolvedCondition_Bool_Exp>;
  _or?: InputMaybe<Array<ResolvedCondition_Bool_Exp>>;
  id?: InputMaybe<String_Comparison_Exp>;
  payoutNumerators?: InputMaybe<String_Array_Comparison_Exp>;
};

/** Ordering options when selecting data from "ResolvedCondition". */
export type ResolvedCondition_Order_By = {
  id?: InputMaybe<Order_By>;
  payoutNumerators?: InputMaybe<Order_By>;
};

/** select columns of table "ResolvedCondition" */
export enum ResolvedCondition_Select_Column {
  /** column name */
  Id = 'id',
  /** column name */
  PayoutNumerators = 'payoutNumerators'
}

/** Streaming cursor of the table "ResolvedCondition" */
export type ResolvedCondition_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: ResolvedCondition_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type ResolvedCondition_Stream_Cursor_Value_Input = {
  /** conditionId, lowercase */
  id?: InputMaybe<Scalars['String']['input']>;
  payoutNumerators?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** columns and relationships of "Session" */
export type Session = {
  __typename?: 'Session';
  blocks: Scalars['jsonb']['output'];
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId: Scalars['Int']['output'];
  /** An array relationship */
  children: Array<ChildMarket>;
  collateralDecimals?: Maybe<Scalars['Int']['output']>;
  collateralSymbol?: Maybe<Scalars['String']['output']>;
  /** the seer factory's collateral */
  collateralToken?: Maybe<Scalars['String']['output']>;
  completedAt: Scalars['numeric']['output'];
  deployedChildCount: Scalars['numeric']['output'];
  deployer: Scalars['String']['output'];
  description?: Maybe<Scalars['String']['output']>;
  factory: Scalars['String']['output'];
  /** An object relationship */
  group?: Maybe<SessionGroup>;
  /** the place the session claims in its group */
  groupIndex?: Maybe<Scalars['Int']['output']>;
  /** null for a session with no group */
  groupStatus?: Maybe<Scalars['groupstatus']['output']>;
  /** set while the session is a member of its group, conflicting or not */
  group_id?: Maybe<Scalars['String']['output']>;
  heroImage?: Maybe<Scalars['String']['output']>;
  icon?: Maybe<Scalars['String']['output']>;
  /** sessionId */
  id: Scalars['String']['output'];
  /** the parent's INVALID outcome token */
  invalidToken?: Maybe<Scalars['String']['output']>;
  itemName?: Maybe<Scalars['String']['output']>;
  itemNamePlural?: Maybe<Scalars['String']['output']>;
  /** market name, outcomes, title, description and child display names, for search  */
  keyword: Scalars['String']['output'];
  /** read from the Seer parent market */
  marketName: Scalars['String']['output'];
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts: Scalars['Int']['output'];
  /** false when the document is unreachable or malformed, which is when every field below is null */
  metadataResolved: Scalars['Boolean']['output'];
  metadataRetryAt?: Maybe<Scalars['numeric']['output']>;
  /** emitted by SessionFactory, fixed at deploy */
  metadataUri: Scalars['String']['output'];
  openedAt: Scalars['numeric']['output'];
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: Maybe<Scalars['numeric']['output']>;
  outcomeCount: Scalars['numeric']['output'];
  /** wrapped ERC-20 per named outcome */
  outcomeTokens: Array<Scalars['String']['output']>;
  outcomes: Array<Scalars['String']['output']>;
  parentMarket: Scalars['String']['output'];
  sessionId: Scalars['numeric']['output'];
  /** resolved from metadataUri */
  title?: Maybe<Scalars['String']['output']>;
  transactionHash: Scalars['String']['output'];
};


/** columns and relationships of "Session" */
export type SessionBlocksArgs = {
  path?: InputMaybe<Scalars['String']['input']>;
};


/** columns and relationships of "Session" */
export type SessionChildrenArgs = {
  distinct_on?: InputMaybe<Array<ChildMarket_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<ChildMarket_Order_By>>;
  where?: InputMaybe<ChildMarket_Bool_Exp>;
};

/** How many sessions the factory has deployed. One row, id `global`. */
export type SessionCounter = {
  __typename?: 'SessionCounter';
  count: Scalars['numeric']['output'];
  id: Scalars['String']['output'];
};

/** Boolean expression to filter rows from the table "SessionCounter". All fields are combined with a logical 'AND'. */
export type SessionCounter_Bool_Exp = {
  _and?: InputMaybe<Array<SessionCounter_Bool_Exp>>;
  _not?: InputMaybe<SessionCounter_Bool_Exp>;
  _or?: InputMaybe<Array<SessionCounter_Bool_Exp>>;
  count?: InputMaybe<Numeric_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "SessionCounter". */
export type SessionCounter_Order_By = {
  count?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
};

/** select columns of table "SessionCounter" */
export enum SessionCounter_Select_Column {
  /** column name */
  Count = 'count',
  /** column name */
  Id = 'id'
}

/** Streaming cursor of the table "SessionCounter" */
export type SessionCounter_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: SessionCounter_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type SessionCounter_Stream_Cursor_Value_Input = {
  count?: InputMaybe<Scalars['numeric']['input']>;
  id?: InputMaybe<Scalars['String']['input']>;
};

/**
 * Sessions shown as one market, from their metadata's group key or the curated table (src/utils/curatedGroups.ts).
 * Every member shares the first member's chain, factory and collateral.
 */
export type SessionGroup = {
  __typename?: 'SessionGroup';
  chainId: Scalars['Int']['output'];
  collateralToken: Scalars['String']['output'];
  /** the first member's claim of the group's size, information only */
  count: Scalars['Int']['output'];
  deployer: Scalars['String']['output'];
  factory: Scalars['String']['output'];
  /** sessions linked to the group, conflicting ones included */
  found: Scalars['Int']['output'];
  /** deployer-key, shared by curated and metadata members with the same key */
  id: Scalars['String']['output'];
  key: Scalars['String']['output'];
  /** An array relationship */
  sessions: Array<Session>;
  title: Scalars['String']['output'];
};


/**
 * Sessions shown as one market, from their metadata's group key or the curated table (src/utils/curatedGroups.ts).
 * Every member shares the first member's chain, factory and collateral.
 */
export type SessionGroupSessionsArgs = {
  distinct_on?: InputMaybe<Array<Session_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Session_Order_By>>;
  where?: InputMaybe<Session_Bool_Exp>;
};

/** Boolean expression to filter rows from the table "SessionGroup". All fields are combined with a logical 'AND'. */
export type SessionGroup_Bool_Exp = {
  _and?: InputMaybe<Array<SessionGroup_Bool_Exp>>;
  _not?: InputMaybe<SessionGroup_Bool_Exp>;
  _or?: InputMaybe<Array<SessionGroup_Bool_Exp>>;
  chainId?: InputMaybe<Int_Comparison_Exp>;
  collateralToken?: InputMaybe<String_Comparison_Exp>;
  count?: InputMaybe<Int_Comparison_Exp>;
  deployer?: InputMaybe<String_Comparison_Exp>;
  factory?: InputMaybe<String_Comparison_Exp>;
  found?: InputMaybe<Int_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  key?: InputMaybe<String_Comparison_Exp>;
  sessions?: InputMaybe<Session_Bool_Exp>;
  title?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "SessionGroup". */
export type SessionGroup_Order_By = {
  chainId?: InputMaybe<Order_By>;
  collateralToken?: InputMaybe<Order_By>;
  count?: InputMaybe<Order_By>;
  deployer?: InputMaybe<Order_By>;
  factory?: InputMaybe<Order_By>;
  found?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  key?: InputMaybe<Order_By>;
  sessions_aggregate?: InputMaybe<Session_Aggregate_Order_By>;
  title?: InputMaybe<Order_By>;
};

/** select columns of table "SessionGroup" */
export enum SessionGroup_Select_Column {
  /** column name */
  ChainId = 'chainId',
  /** column name */
  CollateralToken = 'collateralToken',
  /** column name */
  Count = 'count',
  /** column name */
  Deployer = 'deployer',
  /** column name */
  Factory = 'factory',
  /** column name */
  Found = 'found',
  /** column name */
  Id = 'id',
  /** column name */
  Key = 'key',
  /** column name */
  Title = 'title'
}

/** Streaming cursor of the table "SessionGroup" */
export type SessionGroup_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: SessionGroup_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type SessionGroup_Stream_Cursor_Value_Input = {
  chainId?: InputMaybe<Scalars['Int']['input']>;
  collateralToken?: InputMaybe<Scalars['String']['input']>;
  /** the first member's claim of the group's size, information only */
  count?: InputMaybe<Scalars['Int']['input']>;
  deployer?: InputMaybe<Scalars['String']['input']>;
  factory?: InputMaybe<Scalars['String']['input']>;
  /** sessions linked to the group, conflicting ones included */
  found?: InputMaybe<Scalars['Int']['input']>;
  /** deployer-key, shared by curated and metadata members with the same key */
  id?: InputMaybe<Scalars['String']['input']>;
  key?: InputMaybe<Scalars['String']['input']>;
  title?: InputMaybe<Scalars['String']['input']>;
};

/**
 * A trade wallet's move of a session token, credited to one session. A token that several sessions share is split
 * between them (see src/utils/ledger.ts), so the rows of one session hold its own balances and cost.
 */
export type SessionMove = {
  __typename?: 'SessionMove';
  account: Scalars['String']['output'];
  /** this session's part of the move, positive into the trade wallet */
  amount: Scalars['numeric']['output'];
  blockNumber: Scalars['numeric']['output'];
  /** sDAI this part adds to the session's cost: the parent INVALID tokens a split mints; negative on the row a merge or a liquidity deposit releases */
  cost: Scalars['numeric']['output'];
  /** transactionHash-logIndex-account-session */
  id: Scalars['String']['output'];
  logIndex: Scalars['Int']['output'];
  /** the token left in a redeem, which splits a shared token pro rata by holdings */
  redeemed: Scalars['Boolean']['output'];
  /** An object relationship */
  session?: Maybe<Session>;
  session_id: Scalars['String']['output'];
  /** the token belongs to more than one session */
  shared: Scalars['Boolean']['output'];
  token: Scalars['String']['output'];
  transactionHash: Scalars['String']['output'];
};

/** Boolean expression to filter rows from the table "SessionMove". All fields are combined with a logical 'AND'. */
export type SessionMove_Bool_Exp = {
  _and?: InputMaybe<Array<SessionMove_Bool_Exp>>;
  _not?: InputMaybe<SessionMove_Bool_Exp>;
  _or?: InputMaybe<Array<SessionMove_Bool_Exp>>;
  account?: InputMaybe<String_Comparison_Exp>;
  amount?: InputMaybe<Numeric_Comparison_Exp>;
  blockNumber?: InputMaybe<Numeric_Comparison_Exp>;
  cost?: InputMaybe<Numeric_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  logIndex?: InputMaybe<Int_Comparison_Exp>;
  redeemed?: InputMaybe<Boolean_Comparison_Exp>;
  session?: InputMaybe<Session_Bool_Exp>;
  session_id?: InputMaybe<String_Comparison_Exp>;
  shared?: InputMaybe<Boolean_Comparison_Exp>;
  token?: InputMaybe<String_Comparison_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "SessionMove". */
export type SessionMove_Order_By = {
  account?: InputMaybe<Order_By>;
  amount?: InputMaybe<Order_By>;
  blockNumber?: InputMaybe<Order_By>;
  cost?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  redeemed?: InputMaybe<Order_By>;
  session?: InputMaybe<Session_Order_By>;
  session_id?: InputMaybe<Order_By>;
  shared?: InputMaybe<Order_By>;
  token?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** select columns of table "SessionMove" */
export enum SessionMove_Select_Column {
  /** column name */
  Account = 'account',
  /** column name */
  Amount = 'amount',
  /** column name */
  BlockNumber = 'blockNumber',
  /** column name */
  Cost = 'cost',
  /** column name */
  Id = 'id',
  /** column name */
  LogIndex = 'logIndex',
  /** column name */
  Redeemed = 'redeemed',
  /** column name */
  SessionId = 'session_id',
  /** column name */
  Shared = 'shared',
  /** column name */
  Token = 'token',
  /** column name */
  TransactionHash = 'transactionHash'
}

/** Streaming cursor of the table "SessionMove" */
export type SessionMove_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: SessionMove_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type SessionMove_Stream_Cursor_Value_Input = {
  account?: InputMaybe<Scalars['String']['input']>;
  /** this session's part of the move, positive into the trade wallet */
  amount?: InputMaybe<Scalars['numeric']['input']>;
  blockNumber?: InputMaybe<Scalars['numeric']['input']>;
  /** sDAI this part adds to the session's cost: the parent INVALID tokens a split mints; negative on the row a merge or a liquidity deposit releases */
  cost?: InputMaybe<Scalars['numeric']['input']>;
  /** transactionHash-logIndex-account-session */
  id?: InputMaybe<Scalars['String']['input']>;
  logIndex?: InputMaybe<Scalars['Int']['input']>;
  /** the token left in a redeem, which splits a shared token pro rata by holdings */
  redeemed?: InputMaybe<Scalars['Boolean']['input']>;
  session_id?: InputMaybe<Scalars['String']['input']>;
  /** the token belongs to more than one session */
  shared?: InputMaybe<Scalars['Boolean']['input']>;
  token?: InputMaybe<Scalars['String']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
};

/** order by aggregate values of table "Session" */
export type Session_Aggregate_Order_By = {
  avg?: InputMaybe<Session_Avg_Order_By>;
  count?: InputMaybe<Order_By>;
  max?: InputMaybe<Session_Max_Order_By>;
  min?: InputMaybe<Session_Min_Order_By>;
  stddev?: InputMaybe<Session_Stddev_Order_By>;
  stddev_pop?: InputMaybe<Session_Stddev_Pop_Order_By>;
  stddev_samp?: InputMaybe<Session_Stddev_Samp_Order_By>;
  sum?: InputMaybe<Session_Sum_Order_By>;
  var_pop?: InputMaybe<Session_Var_Pop_Order_By>;
  var_samp?: InputMaybe<Session_Var_Samp_Order_By>;
  variance?: InputMaybe<Session_Variance_Order_By>;
};

/** order by avg() on columns of table "Session" */
export type Session_Avg_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** Boolean expression to filter rows from the table "Session". All fields are combined with a logical 'AND'. */
export type Session_Bool_Exp = {
  _and?: InputMaybe<Array<Session_Bool_Exp>>;
  _not?: InputMaybe<Session_Bool_Exp>;
  _or?: InputMaybe<Array<Session_Bool_Exp>>;
  blocks?: InputMaybe<Jsonb_Comparison_Exp>;
  chainId?: InputMaybe<Int_Comparison_Exp>;
  children?: InputMaybe<ChildMarket_Bool_Exp>;
  collateralDecimals?: InputMaybe<Int_Comparison_Exp>;
  collateralSymbol?: InputMaybe<String_Comparison_Exp>;
  collateralToken?: InputMaybe<String_Comparison_Exp>;
  completedAt?: InputMaybe<Numeric_Comparison_Exp>;
  deployedChildCount?: InputMaybe<Numeric_Comparison_Exp>;
  deployer?: InputMaybe<String_Comparison_Exp>;
  description?: InputMaybe<String_Comparison_Exp>;
  factory?: InputMaybe<String_Comparison_Exp>;
  group?: InputMaybe<SessionGroup_Bool_Exp>;
  groupIndex?: InputMaybe<Int_Comparison_Exp>;
  groupStatus?: InputMaybe<Groupstatus_Comparison_Exp>;
  group_id?: InputMaybe<String_Comparison_Exp>;
  heroImage?: InputMaybe<String_Comparison_Exp>;
  icon?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  invalidToken?: InputMaybe<String_Comparison_Exp>;
  itemName?: InputMaybe<String_Comparison_Exp>;
  itemNamePlural?: InputMaybe<String_Comparison_Exp>;
  keyword?: InputMaybe<String_Comparison_Exp>;
  marketName?: InputMaybe<String_Comparison_Exp>;
  metadataAttempts?: InputMaybe<Int_Comparison_Exp>;
  metadataResolved?: InputMaybe<Boolean_Comparison_Exp>;
  metadataRetryAt?: InputMaybe<Numeric_Comparison_Exp>;
  metadataUri?: InputMaybe<String_Comparison_Exp>;
  openedAt?: InputMaybe<Numeric_Comparison_Exp>;
  openingTime?: InputMaybe<Numeric_Comparison_Exp>;
  outcomeCount?: InputMaybe<Numeric_Comparison_Exp>;
  outcomeTokens?: InputMaybe<String_Array_Comparison_Exp>;
  outcomes?: InputMaybe<String_Array_Comparison_Exp>;
  parentMarket?: InputMaybe<String_Comparison_Exp>;
  sessionId?: InputMaybe<Numeric_Comparison_Exp>;
  title?: InputMaybe<String_Comparison_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
};

/** order by max() on columns of table "Session" */
export type Session_Max_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  collateralSymbol?: InputMaybe<Order_By>;
  /** the seer factory's collateral */
  collateralToken?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  deployer?: InputMaybe<Order_By>;
  description?: InputMaybe<Order_By>;
  factory?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** null for a session with no group */
  groupStatus?: InputMaybe<Order_By>;
  /** set while the session is a member of its group, conflicting or not */
  group_id?: InputMaybe<Order_By>;
  heroImage?: InputMaybe<Order_By>;
  icon?: InputMaybe<Order_By>;
  /** sessionId */
  id?: InputMaybe<Order_By>;
  /** the parent's INVALID outcome token */
  invalidToken?: InputMaybe<Order_By>;
  itemName?: InputMaybe<Order_By>;
  itemNamePlural?: InputMaybe<Order_By>;
  /** market name, outcomes, title, description and child display names, for search  */
  keyword?: InputMaybe<Order_By>;
  /** read from the Seer parent market */
  marketName?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  /** emitted by SessionFactory, fixed at deploy */
  metadataUri?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  /** wrapped ERC-20 per named outcome */
  outcomeTokens?: InputMaybe<Order_By>;
  outcomes?: InputMaybe<Order_By>;
  parentMarket?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
  /** resolved from metadataUri */
  title?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** order by min() on columns of table "Session" */
export type Session_Min_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  collateralSymbol?: InputMaybe<Order_By>;
  /** the seer factory's collateral */
  collateralToken?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  deployer?: InputMaybe<Order_By>;
  description?: InputMaybe<Order_By>;
  factory?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** null for a session with no group */
  groupStatus?: InputMaybe<Order_By>;
  /** set while the session is a member of its group, conflicting or not */
  group_id?: InputMaybe<Order_By>;
  heroImage?: InputMaybe<Order_By>;
  icon?: InputMaybe<Order_By>;
  /** sessionId */
  id?: InputMaybe<Order_By>;
  /** the parent's INVALID outcome token */
  invalidToken?: InputMaybe<Order_By>;
  itemName?: InputMaybe<Order_By>;
  itemNamePlural?: InputMaybe<Order_By>;
  /** market name, outcomes, title, description and child display names, for search  */
  keyword?: InputMaybe<Order_By>;
  /** read from the Seer parent market */
  marketName?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  /** emitted by SessionFactory, fixed at deploy */
  metadataUri?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  /** wrapped ERC-20 per named outcome */
  outcomeTokens?: InputMaybe<Order_By>;
  outcomes?: InputMaybe<Order_By>;
  parentMarket?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
  /** resolved from metadataUri */
  title?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** Ordering options when selecting data from "Session". */
export type Session_Order_By = {
  blocks?: InputMaybe<Order_By>;
  chainId?: InputMaybe<Order_By>;
  children_aggregate?: InputMaybe<ChildMarket_Aggregate_Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  collateralSymbol?: InputMaybe<Order_By>;
  collateralToken?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  deployer?: InputMaybe<Order_By>;
  description?: InputMaybe<Order_By>;
  factory?: InputMaybe<Order_By>;
  group?: InputMaybe<SessionGroup_Order_By>;
  groupIndex?: InputMaybe<Order_By>;
  groupStatus?: InputMaybe<Order_By>;
  group_id?: InputMaybe<Order_By>;
  heroImage?: InputMaybe<Order_By>;
  icon?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  invalidToken?: InputMaybe<Order_By>;
  itemName?: InputMaybe<Order_By>;
  itemNamePlural?: InputMaybe<Order_By>;
  keyword?: InputMaybe<Order_By>;
  marketName?: InputMaybe<Order_By>;
  metadataAttempts?: InputMaybe<Order_By>;
  metadataResolved?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  metadataUri?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  outcomeTokens?: InputMaybe<Order_By>;
  outcomes?: InputMaybe<Order_By>;
  parentMarket?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
  title?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** select columns of table "Session" */
export enum Session_Select_Column {
  /** column name */
  Blocks = 'blocks',
  /** column name */
  ChainId = 'chainId',
  /** column name */
  CollateralDecimals = 'collateralDecimals',
  /** column name */
  CollateralSymbol = 'collateralSymbol',
  /** column name */
  CollateralToken = 'collateralToken',
  /** column name */
  CompletedAt = 'completedAt',
  /** column name */
  DeployedChildCount = 'deployedChildCount',
  /** column name */
  Deployer = 'deployer',
  /** column name */
  Description = 'description',
  /** column name */
  Factory = 'factory',
  /** column name */
  GroupIndex = 'groupIndex',
  /** column name */
  GroupStatus = 'groupStatus',
  /** column name */
  GroupId = 'group_id',
  /** column name */
  HeroImage = 'heroImage',
  /** column name */
  Icon = 'icon',
  /** column name */
  Id = 'id',
  /** column name */
  InvalidToken = 'invalidToken',
  /** column name */
  ItemName = 'itemName',
  /** column name */
  ItemNamePlural = 'itemNamePlural',
  /** column name */
  Keyword = 'keyword',
  /** column name */
  MarketName = 'marketName',
  /** column name */
  MetadataAttempts = 'metadataAttempts',
  /** column name */
  MetadataResolved = 'metadataResolved',
  /** column name */
  MetadataRetryAt = 'metadataRetryAt',
  /** column name */
  MetadataUri = 'metadataUri',
  /** column name */
  OpenedAt = 'openedAt',
  /** column name */
  OpeningTime = 'openingTime',
  /** column name */
  OutcomeCount = 'outcomeCount',
  /** column name */
  OutcomeTokens = 'outcomeTokens',
  /** column name */
  Outcomes = 'outcomes',
  /** column name */
  ParentMarket = 'parentMarket',
  /** column name */
  SessionId = 'sessionId',
  /** column name */
  Title = 'title',
  /** column name */
  TransactionHash = 'transactionHash'
}

/** order by stddev() on columns of table "Session" */
export type Session_Stddev_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** order by stddev_pop() on columns of table "Session" */
export type Session_Stddev_Pop_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** order by stddev_samp() on columns of table "Session" */
export type Session_Stddev_Samp_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** Streaming cursor of the table "Session" */
export type Session_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Session_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Session_Stream_Cursor_Value_Input = {
  blocks?: InputMaybe<Scalars['jsonb']['input']>;
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Scalars['Int']['input']>;
  collateralDecimals?: InputMaybe<Scalars['Int']['input']>;
  collateralSymbol?: InputMaybe<Scalars['String']['input']>;
  /** the seer factory's collateral */
  collateralToken?: InputMaybe<Scalars['String']['input']>;
  completedAt?: InputMaybe<Scalars['numeric']['input']>;
  deployedChildCount?: InputMaybe<Scalars['numeric']['input']>;
  deployer?: InputMaybe<Scalars['String']['input']>;
  description?: InputMaybe<Scalars['String']['input']>;
  factory?: InputMaybe<Scalars['String']['input']>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Scalars['Int']['input']>;
  /** null for a session with no group */
  groupStatus?: InputMaybe<Scalars['groupstatus']['input']>;
  /** set while the session is a member of its group, conflicting or not */
  group_id?: InputMaybe<Scalars['String']['input']>;
  heroImage?: InputMaybe<Scalars['String']['input']>;
  icon?: InputMaybe<Scalars['String']['input']>;
  /** sessionId */
  id?: InputMaybe<Scalars['String']['input']>;
  /** the parent's INVALID outcome token */
  invalidToken?: InputMaybe<Scalars['String']['input']>;
  itemName?: InputMaybe<Scalars['String']['input']>;
  itemNamePlural?: InputMaybe<Scalars['String']['input']>;
  /** market name, outcomes, title, description and child display names, for search  */
  keyword?: InputMaybe<Scalars['String']['input']>;
  /** read from the Seer parent market */
  marketName?: InputMaybe<Scalars['String']['input']>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Scalars['Int']['input']>;
  /** false when the document is unreachable or malformed, which is when every field below is null */
  metadataResolved?: InputMaybe<Scalars['Boolean']['input']>;
  metadataRetryAt?: InputMaybe<Scalars['numeric']['input']>;
  /** emitted by SessionFactory, fixed at deploy */
  metadataUri?: InputMaybe<Scalars['String']['input']>;
  openedAt?: InputMaybe<Scalars['numeric']['input']>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Scalars['numeric']['input']>;
  outcomeCount?: InputMaybe<Scalars['numeric']['input']>;
  /** wrapped ERC-20 per named outcome */
  outcomeTokens?: InputMaybe<Array<Scalars['String']['input']>>;
  outcomes?: InputMaybe<Array<Scalars['String']['input']>>;
  parentMarket?: InputMaybe<Scalars['String']['input']>;
  sessionId?: InputMaybe<Scalars['numeric']['input']>;
  /** resolved from metadataUri */
  title?: InputMaybe<Scalars['String']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
};

/** order by sum() on columns of table "Session" */
export type Session_Sum_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** order by var_pop() on columns of table "Session" */
export type Session_Var_Pop_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** order by var_samp() on columns of table "Session" */
export type Session_Var_Samp_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** order by variance() on columns of table "Session" */
export type Session_Variance_Order_By = {
  /** the chain and SessionFactory that emitted the session, lowercase */
  chainId?: InputMaybe<Order_By>;
  collateralDecimals?: InputMaybe<Order_By>;
  completedAt?: InputMaybe<Order_By>;
  deployedChildCount?: InputMaybe<Order_By>;
  /** the place the session claims in its group */
  groupIndex?: InputMaybe<Order_By>;
  /** the last fetch attempt, 0 at deploy; while unresolved, the next is due at metadataRetryAt, a block number */
  metadataAttempts?: InputMaybe<Order_By>;
  metadataRetryAt?: InputMaybe<Order_By>;
  openedAt?: InputMaybe<Order_By>;
  /** the Reality question's opening time, when answers can be submitted */
  openingTime?: InputMaybe<Order_By>;
  outcomeCount?: InputMaybe<Order_By>;
  sessionId?: InputMaybe<Order_By>;
};

/** Boolean expression to compare columns of type "String". All fields are combined with logical 'AND'. */
export type String_Array_Comparison_Exp = {
  /** is the array contained in the given array value */
  _contained_in?: InputMaybe<Array<Scalars['String']['input']>>;
  /** does the array contain the given value */
  _contains?: InputMaybe<Array<Scalars['String']['input']>>;
  _eq?: InputMaybe<Array<Scalars['String']['input']>>;
  _gt?: InputMaybe<Array<Scalars['String']['input']>>;
  _gte?: InputMaybe<Array<Scalars['String']['input']>>;
  _in?: InputMaybe<Array<Array<Scalars['String']['input']>>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Array<Scalars['String']['input']>>;
  _lte?: InputMaybe<Array<Scalars['String']['input']>>;
  _neq?: InputMaybe<Array<Scalars['String']['input']>>;
  _nin?: InputMaybe<Array<Array<Scalars['String']['input']>>>;
};

/** Boolean expression to compare columns of type "String". All fields are combined with logical 'AND'. */
export type String_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['String']['input']>;
  _gt?: InputMaybe<Scalars['String']['input']>;
  _gte?: InputMaybe<Scalars['String']['input']>;
  /** does the column match the given case-insensitive pattern */
  _ilike?: InputMaybe<Scalars['String']['input']>;
  _in?: InputMaybe<Array<Scalars['String']['input']>>;
  /** does the column match the given POSIX regular expression, case insensitive */
  _iregex?: InputMaybe<Scalars['String']['input']>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  /** does the column match the given pattern */
  _like?: InputMaybe<Scalars['String']['input']>;
  _lt?: InputMaybe<Scalars['String']['input']>;
  _lte?: InputMaybe<Scalars['String']['input']>;
  _neq?: InputMaybe<Scalars['String']['input']>;
  /** does the column NOT match the given case-insensitive pattern */
  _nilike?: InputMaybe<Scalars['String']['input']>;
  _nin?: InputMaybe<Array<Scalars['String']['input']>>;
  /** does the column NOT match the given POSIX regular expression, case insensitive */
  _niregex?: InputMaybe<Scalars['String']['input']>;
  /** does the column NOT match the given pattern */
  _nlike?: InputMaybe<Scalars['String']['input']>;
  /** does the column NOT match the given POSIX regular expression, case sensitive */
  _nregex?: InputMaybe<Scalars['String']['input']>;
  /** does the column NOT match the given SQL regular expression */
  _nsimilar?: InputMaybe<Scalars['String']['input']>;
  /** does the column match the given POSIX regular expression, case sensitive */
  _regex?: InputMaybe<Scalars['String']['input']>;
  /** does the column match the given SQL regular expression */
  _similar?: InputMaybe<Scalars['String']['input']>;
};

/** A swap through a followed pool */
export type Swap = {
  __typename?: 'Swap';
  blockNumber: Scalars['numeric']['output'];
  /** An object relationship */
  childMarket?: Maybe<ChildMarket>;
  childMarket_id: Scalars['String']['output'];
  /** An object relationship */
  executor?: Maybe<Executor>;
  /** set when the swap paid out to one of our executors */
  executor_id?: Maybe<Scalars['String']['output']>;
  /** transactionHash-logIndex */
  id: Scalars['String']['output'];
  logIndex: Scalars['Int']['output'];
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount: Scalars['numeric']['output'];
  /** An object relationship */
  pool?: Maybe<Pool>;
  pool_id: Scalars['String']['output'];
  priceAfter: Scalars['numeric']['output'];
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore: Scalars['numeric']['output'];
  /** the transaction's sender, lowercase; the pool event's own sender is the router that called it */
  sender?: Maybe<Scalars['String']['output']>;
  tickAfter: Scalars['Int']['output'];
  tickBefore: Scalars['Int']['output'];
  timestamp: Scalars['numeric']['output'];
  transactionHash: Scalars['String']['output'];
  underlyingAmount: Scalars['numeric']['output'];
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: Maybe<Scalars['numeric']['output']>;
};

/** order by aggregate values of table "Swap" */
export type Swap_Aggregate_Order_By = {
  avg?: InputMaybe<Swap_Avg_Order_By>;
  count?: InputMaybe<Order_By>;
  max?: InputMaybe<Swap_Max_Order_By>;
  min?: InputMaybe<Swap_Min_Order_By>;
  stddev?: InputMaybe<Swap_Stddev_Order_By>;
  stddev_pop?: InputMaybe<Swap_Stddev_Pop_Order_By>;
  stddev_samp?: InputMaybe<Swap_Stddev_Samp_Order_By>;
  sum?: InputMaybe<Swap_Sum_Order_By>;
  var_pop?: InputMaybe<Swap_Var_Pop_Order_By>;
  var_samp?: InputMaybe<Swap_Var_Samp_Order_By>;
  variance?: InputMaybe<Swap_Variance_Order_By>;
};

/** order by avg() on columns of table "Swap" */
export type Swap_Avg_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** Boolean expression to filter rows from the table "Swap". All fields are combined with a logical 'AND'. */
export type Swap_Bool_Exp = {
  _and?: InputMaybe<Array<Swap_Bool_Exp>>;
  _not?: InputMaybe<Swap_Bool_Exp>;
  _or?: InputMaybe<Array<Swap_Bool_Exp>>;
  blockNumber?: InputMaybe<Numeric_Comparison_Exp>;
  childMarket?: InputMaybe<ChildMarket_Bool_Exp>;
  childMarket_id?: InputMaybe<String_Comparison_Exp>;
  executor?: InputMaybe<Executor_Bool_Exp>;
  executor_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  logIndex?: InputMaybe<Int_Comparison_Exp>;
  outcomeAmount?: InputMaybe<Numeric_Comparison_Exp>;
  pool?: InputMaybe<Pool_Bool_Exp>;
  pool_id?: InputMaybe<String_Comparison_Exp>;
  priceAfter?: InputMaybe<Numeric_Comparison_Exp>;
  priceBefore?: InputMaybe<Numeric_Comparison_Exp>;
  sender?: InputMaybe<String_Comparison_Exp>;
  tickAfter?: InputMaybe<Int_Comparison_Exp>;
  tickBefore?: InputMaybe<Int_Comparison_Exp>;
  timestamp?: InputMaybe<Numeric_Comparison_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
  underlyingAmount?: InputMaybe<Numeric_Comparison_Exp>;
  underlyingPerOutcomeAfter?: InputMaybe<Numeric_Comparison_Exp>;
};

/** order by max() on columns of table "Swap" */
export type Swap_Max_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  /** set when the swap paid out to one of our executors */
  executor_id?: InputMaybe<Order_By>;
  /** transactionHash-logIndex */
  id?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  pool_id?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  /** the transaction's sender, lowercase; the pool event's own sender is the router that called it */
  sender?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** order by min() on columns of table "Swap" */
export type Swap_Min_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  /** set when the swap paid out to one of our executors */
  executor_id?: InputMaybe<Order_By>;
  /** transactionHash-logIndex */
  id?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  pool_id?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  /** the transaction's sender, lowercase; the pool event's own sender is the router that called it */
  sender?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** Ordering options when selecting data from "Swap". */
export type Swap_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  childMarket?: InputMaybe<ChildMarket_Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  executor?: InputMaybe<Executor_Order_By>;
  executor_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  outcomeAmount?: InputMaybe<Order_By>;
  pool?: InputMaybe<Pool_Order_By>;
  pool_id?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  priceBefore?: InputMaybe<Order_By>;
  sender?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** select columns of table "Swap" */
export enum Swap_Select_Column {
  /** column name */
  BlockNumber = 'blockNumber',
  /** column name */
  ChildMarketId = 'childMarket_id',
  /** column name */
  ExecutorId = 'executor_id',
  /** column name */
  Id = 'id',
  /** column name */
  LogIndex = 'logIndex',
  /** column name */
  OutcomeAmount = 'outcomeAmount',
  /** column name */
  PoolId = 'pool_id',
  /** column name */
  PriceAfter = 'priceAfter',
  /** column name */
  PriceBefore = 'priceBefore',
  /** column name */
  Sender = 'sender',
  /** column name */
  TickAfter = 'tickAfter',
  /** column name */
  TickBefore = 'tickBefore',
  /** column name */
  Timestamp = 'timestamp',
  /** column name */
  TransactionHash = 'transactionHash',
  /** column name */
  UnderlyingAmount = 'underlyingAmount',
  /** column name */
  UnderlyingPerOutcomeAfter = 'underlyingPerOutcomeAfter'
}

/** order by stddev() on columns of table "Swap" */
export type Swap_Stddev_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** order by stddev_pop() on columns of table "Swap" */
export type Swap_Stddev_Pop_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** order by stddev_samp() on columns of table "Swap" */
export type Swap_Stddev_Samp_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** Streaming cursor of the table "Swap" */
export type Swap_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Swap_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Swap_Stream_Cursor_Value_Input = {
  blockNumber?: InputMaybe<Scalars['numeric']['input']>;
  childMarket_id?: InputMaybe<Scalars['String']['input']>;
  /** set when the swap paid out to one of our executors */
  executor_id?: InputMaybe<Scalars['String']['input']>;
  /** transactionHash-logIndex */
  id?: InputMaybe<Scalars['String']['input']>;
  logIndex?: InputMaybe<Scalars['Int']['input']>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Scalars['numeric']['input']>;
  pool_id?: InputMaybe<Scalars['String']['input']>;
  priceAfter?: InputMaybe<Scalars['numeric']['input']>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Scalars['numeric']['input']>;
  /** the transaction's sender, lowercase; the pool event's own sender is the router that called it */
  sender?: InputMaybe<Scalars['String']['input']>;
  tickAfter?: InputMaybe<Scalars['Int']['input']>;
  tickBefore?: InputMaybe<Scalars['Int']['input']>;
  timestamp?: InputMaybe<Scalars['numeric']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
  underlyingAmount?: InputMaybe<Scalars['numeric']['input']>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Scalars['numeric']['input']>;
};

/** order by sum() on columns of table "Swap" */
export type Swap_Sum_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** order by var_pop() on columns of table "Swap" */
export type Swap_Var_Pop_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** order by var_samp() on columns of table "Swap" */
export type Swap_Var_Samp_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/** order by variance() on columns of table "Swap" */
export type Swap_Variance_Order_By = {
  blockNumber?: InputMaybe<Order_By>;
  logIndex?: InputMaybe<Order_By>;
  /** signed from the pool's side, so the outcome amount is negative when the trader bought */
  outcomeAmount?: InputMaybe<Order_By>;
  priceAfter?: InputMaybe<Order_By>;
  /** sqrt prices X96: what the previous swap left the pool at, and what this one did */
  priceBefore?: InputMaybe<Order_By>;
  tickAfter?: InputMaybe<Order_By>;
  tickBefore?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  underlyingAmount?: InputMaybe<Order_By>;
  /** the actual price after this swap: underlying per whole outcome token, 1e18-scaled */
  underlyingPerOutcomeAfter?: InputMaybe<Order_By>;
};

/**
 * An outcome or underlying token. An outcome token belongs to one child market; an underlying is
 * a parent outcome token, priced against by every child conditional on that outcome, so its
 * markets are the ChildMarket rows whose underlyingToken it is.
 */
export type Token = {
  __typename?: 'Token';
  /** An object relationship */
  childMarket?: Maybe<ChildMarket>;
  /** the child market an outcome token belongs to; null for an underlying */
  childMarket_id?: Maybe<Scalars['String']['output']>;
  /** null where the on-chain read failed */
  decimals?: Maybe<Scalars['Int']['output']>;
  /** token address, lowercase */
  id: Scalars['String']['output'];
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: Maybe<Scalars['Int']['output']>;
  symbol?: Maybe<Scalars['String']['output']>;
};

/** order by aggregate values of table "Token" */
export type Token_Aggregate_Order_By = {
  avg?: InputMaybe<Token_Avg_Order_By>;
  count?: InputMaybe<Order_By>;
  max?: InputMaybe<Token_Max_Order_By>;
  min?: InputMaybe<Token_Min_Order_By>;
  stddev?: InputMaybe<Token_Stddev_Order_By>;
  stddev_pop?: InputMaybe<Token_Stddev_Pop_Order_By>;
  stddev_samp?: InputMaybe<Token_Stddev_Samp_Order_By>;
  sum?: InputMaybe<Token_Sum_Order_By>;
  var_pop?: InputMaybe<Token_Var_Pop_Order_By>;
  var_samp?: InputMaybe<Token_Var_Samp_Order_By>;
  variance?: InputMaybe<Token_Variance_Order_By>;
};

/** order by avg() on columns of table "Token" */
export type Token_Avg_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** Boolean expression to filter rows from the table "Token". All fields are combined with a logical 'AND'. */
export type Token_Bool_Exp = {
  _and?: InputMaybe<Array<Token_Bool_Exp>>;
  _not?: InputMaybe<Token_Bool_Exp>;
  _or?: InputMaybe<Array<Token_Bool_Exp>>;
  childMarket?: InputMaybe<ChildMarket_Bool_Exp>;
  childMarket_id?: InputMaybe<String_Comparison_Exp>;
  decimals?: InputMaybe<Int_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  outcomeIndex?: InputMaybe<Int_Comparison_Exp>;
  symbol?: InputMaybe<String_Comparison_Exp>;
};

/** order by max() on columns of table "Token" */
export type Token_Max_Order_By = {
  /** the child market an outcome token belongs to; null for an underlying */
  childMarket_id?: InputMaybe<Order_By>;
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** token address, lowercase */
  id?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
  symbol?: InputMaybe<Order_By>;
};

/** order by min() on columns of table "Token" */
export type Token_Min_Order_By = {
  /** the child market an outcome token belongs to; null for an underlying */
  childMarket_id?: InputMaybe<Order_By>;
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** token address, lowercase */
  id?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
  symbol?: InputMaybe<Order_By>;
};

/** Ordering options when selecting data from "Token". */
export type Token_Order_By = {
  childMarket?: InputMaybe<ChildMarket_Order_By>;
  childMarket_id?: InputMaybe<Order_By>;
  decimals?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  outcomeIndex?: InputMaybe<Order_By>;
  symbol?: InputMaybe<Order_By>;
};

/** select columns of table "Token" */
export enum Token_Select_Column {
  /** column name */
  ChildMarketId = 'childMarket_id',
  /** column name */
  Decimals = 'decimals',
  /** column name */
  Id = 'id',
  /** column name */
  OutcomeIndex = 'outcomeIndex',
  /** column name */
  Symbol = 'symbol'
}

/** order by stddev() on columns of table "Token" */
export type Token_Stddev_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** order by stddev_pop() on columns of table "Token" */
export type Token_Stddev_Pop_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** order by stddev_samp() on columns of table "Token" */
export type Token_Stddev_Samp_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** Streaming cursor of the table "Token" */
export type Token_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Token_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Token_Stream_Cursor_Value_Input = {
  /** the child market an outcome token belongs to; null for an underlying */
  childMarket_id?: InputMaybe<Scalars['String']['input']>;
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Scalars['Int']['input']>;
  /** token address, lowercase */
  id?: InputMaybe<Scalars['String']['input']>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Scalars['Int']['input']>;
  symbol?: InputMaybe<Scalars['String']['input']>;
};

/** order by sum() on columns of table "Token" */
export type Token_Sum_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** order by var_pop() on columns of table "Token" */
export type Token_Var_Pop_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** order by var_samp() on columns of table "Token" */
export type Token_Var_Samp_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** order by variance() on columns of table "Token" */
export type Token_Variance_Order_By = {
  /** null where the on-chain read failed */
  decimals?: InputMaybe<Order_By>;
  /** 0 is DOWN and 1 is UP; null for the underlying */
  outcomeIndex?: InputMaybe<Order_By>;
};

/** A token movement in or out of an executor. */
export type Transfer = {
  __typename?: 'Transfer';
  /** positive into the executor, negative out */
  amount: Scalars['numeric']['output'];
  blockNumber: Scalars['numeric']['output'];
  /** who the tokens came from or went to */
  counterparty: Scalars['String']['output'];
  /** An object relationship */
  executor?: Maybe<Executor>;
  executor_id: Scalars['String']['output'];
  /** transactionHash-logIndex-executor */
  id: Scalars['String']['output'];
  timestamp: Scalars['numeric']['output'];
  token: Scalars['String']['output'];
  transactionHash: Scalars['String']['output'];
};

/** Boolean expression to filter rows from the table "Transfer". All fields are combined with a logical 'AND'. */
export type Transfer_Bool_Exp = {
  _and?: InputMaybe<Array<Transfer_Bool_Exp>>;
  _not?: InputMaybe<Transfer_Bool_Exp>;
  _or?: InputMaybe<Array<Transfer_Bool_Exp>>;
  amount?: InputMaybe<Numeric_Comparison_Exp>;
  blockNumber?: InputMaybe<Numeric_Comparison_Exp>;
  counterparty?: InputMaybe<String_Comparison_Exp>;
  executor?: InputMaybe<Executor_Bool_Exp>;
  executor_id?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  timestamp?: InputMaybe<Numeric_Comparison_Exp>;
  token?: InputMaybe<String_Comparison_Exp>;
  transactionHash?: InputMaybe<String_Comparison_Exp>;
};

/** Ordering options when selecting data from "Transfer". */
export type Transfer_Order_By = {
  amount?: InputMaybe<Order_By>;
  blockNumber?: InputMaybe<Order_By>;
  counterparty?: InputMaybe<Order_By>;
  executor?: InputMaybe<Executor_Order_By>;
  executor_id?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  timestamp?: InputMaybe<Order_By>;
  token?: InputMaybe<Order_By>;
  transactionHash?: InputMaybe<Order_By>;
};

/** select columns of table "Transfer" */
export enum Transfer_Select_Column {
  /** column name */
  Amount = 'amount',
  /** column name */
  BlockNumber = 'blockNumber',
  /** column name */
  Counterparty = 'counterparty',
  /** column name */
  ExecutorId = 'executor_id',
  /** column name */
  Id = 'id',
  /** column name */
  Timestamp = 'timestamp',
  /** column name */
  Token = 'token',
  /** column name */
  TransactionHash = 'transactionHash'
}

/** Streaming cursor of the table "Transfer" */
export type Transfer_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Transfer_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Transfer_Stream_Cursor_Value_Input = {
  /** positive into the executor, negative out */
  amount?: InputMaybe<Scalars['numeric']['input']>;
  blockNumber?: InputMaybe<Scalars['numeric']['input']>;
  /** who the tokens came from or went to */
  counterparty?: InputMaybe<Scalars['String']['input']>;
  executor_id?: InputMaybe<Scalars['String']['input']>;
  /** transactionHash-logIndex-executor */
  id?: InputMaybe<Scalars['String']['input']>;
  timestamp?: InputMaybe<Scalars['numeric']['input']>;
  token?: InputMaybe<Scalars['String']['input']>;
  transactionHash?: InputMaybe<Scalars['String']['input']>;
};

/**
 * A trade wallet's tokens in one session that came back from a liquidity position and carry no cost, by weight: a
 * parent outcome token 2, a child's DOWN or UP 1 (see src/utils/ledger.ts).
 */
export type UncostedHolding = {
  __typename?: 'UncostedHolding';
  account: Scalars['String']['output'];
  /** account-session */
  id: Scalars['String']['output'];
  /** An object relationship */
  session?: Maybe<Session>;
  session_id: Scalars['String']['output'];
  weight: Scalars['numeric']['output'];
};

/** Boolean expression to filter rows from the table "UncostedHolding". All fields are combined with a logical 'AND'. */
export type UncostedHolding_Bool_Exp = {
  _and?: InputMaybe<Array<UncostedHolding_Bool_Exp>>;
  _not?: InputMaybe<UncostedHolding_Bool_Exp>;
  _or?: InputMaybe<Array<UncostedHolding_Bool_Exp>>;
  account?: InputMaybe<String_Comparison_Exp>;
  id?: InputMaybe<String_Comparison_Exp>;
  session?: InputMaybe<Session_Bool_Exp>;
  session_id?: InputMaybe<String_Comparison_Exp>;
  weight?: InputMaybe<Numeric_Comparison_Exp>;
};

/** Ordering options when selecting data from "UncostedHolding". */
export type UncostedHolding_Order_By = {
  account?: InputMaybe<Order_By>;
  id?: InputMaybe<Order_By>;
  session?: InputMaybe<Session_Order_By>;
  session_id?: InputMaybe<Order_By>;
  weight?: InputMaybe<Order_By>;
};

/** select columns of table "UncostedHolding" */
export enum UncostedHolding_Select_Column {
  /** column name */
  Account = 'account',
  /** column name */
  Id = 'id',
  /** column name */
  SessionId = 'session_id',
  /** column name */
  Weight = 'weight'
}

/** Streaming cursor of the table "UncostedHolding" */
export type UncostedHolding_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: UncostedHolding_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type UncostedHolding_Stream_Cursor_Value_Input = {
  account?: InputMaybe<Scalars['String']['input']>;
  /** account-session */
  id?: InputMaybe<Scalars['String']['input']>;
  session_id?: InputMaybe<Scalars['String']['input']>;
  weight?: InputMaybe<Scalars['numeric']['input']>;
};

/** columns and relationships of "_meta" */
export type _Meta = {
  __typename?: '_meta';
  bufferBlock?: Maybe<Scalars['Int']['output']>;
  chainId?: Maybe<Scalars['Int']['output']>;
  endBlock?: Maybe<Scalars['Int']['output']>;
  eventsProcessed?: Maybe<Scalars['Float']['output']>;
  firstEventBlock?: Maybe<Scalars['Int']['output']>;
  isReady?: Maybe<Scalars['Boolean']['output']>;
  progressBlock?: Maybe<Scalars['Int']['output']>;
  readyAt?: Maybe<Scalars['timestamptz']['output']>;
  sourceBlock?: Maybe<Scalars['Int']['output']>;
  startBlock?: Maybe<Scalars['Int']['output']>;
};

/** Boolean expression to filter rows from the table "_meta". All fields are combined with a logical 'AND'. */
export type _Meta_Bool_Exp = {
  _and?: InputMaybe<Array<_Meta_Bool_Exp>>;
  _not?: InputMaybe<_Meta_Bool_Exp>;
  _or?: InputMaybe<Array<_Meta_Bool_Exp>>;
  bufferBlock?: InputMaybe<Int_Comparison_Exp>;
  chainId?: InputMaybe<Int_Comparison_Exp>;
  endBlock?: InputMaybe<Int_Comparison_Exp>;
  eventsProcessed?: InputMaybe<Float_Comparison_Exp>;
  firstEventBlock?: InputMaybe<Int_Comparison_Exp>;
  isReady?: InputMaybe<Boolean_Comparison_Exp>;
  progressBlock?: InputMaybe<Int_Comparison_Exp>;
  readyAt?: InputMaybe<Timestamptz_Comparison_Exp>;
  sourceBlock?: InputMaybe<Int_Comparison_Exp>;
  startBlock?: InputMaybe<Int_Comparison_Exp>;
};

/** Ordering options when selecting data from "_meta". */
export type _Meta_Order_By = {
  bufferBlock?: InputMaybe<Order_By>;
  chainId?: InputMaybe<Order_By>;
  endBlock?: InputMaybe<Order_By>;
  eventsProcessed?: InputMaybe<Order_By>;
  firstEventBlock?: InputMaybe<Order_By>;
  isReady?: InputMaybe<Order_By>;
  progressBlock?: InputMaybe<Order_By>;
  readyAt?: InputMaybe<Order_By>;
  sourceBlock?: InputMaybe<Order_By>;
  startBlock?: InputMaybe<Order_By>;
};

/** select columns of table "_meta" */
export enum _Meta_Select_Column {
  /** column name */
  BufferBlock = 'bufferBlock',
  /** column name */
  ChainId = 'chainId',
  /** column name */
  EndBlock = 'endBlock',
  /** column name */
  EventsProcessed = 'eventsProcessed',
  /** column name */
  FirstEventBlock = 'firstEventBlock',
  /** column name */
  IsReady = 'isReady',
  /** column name */
  ProgressBlock = 'progressBlock',
  /** column name */
  ReadyAt = 'readyAt',
  /** column name */
  SourceBlock = 'sourceBlock',
  /** column name */
  StartBlock = 'startBlock'
}

/** Streaming cursor of the table "_meta" */
export type _Meta_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: _Meta_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type _Meta_Stream_Cursor_Value_Input = {
  bufferBlock?: InputMaybe<Scalars['Int']['input']>;
  chainId?: InputMaybe<Scalars['Int']['input']>;
  endBlock?: InputMaybe<Scalars['Int']['input']>;
  eventsProcessed?: InputMaybe<Scalars['Float']['input']>;
  firstEventBlock?: InputMaybe<Scalars['Int']['input']>;
  isReady?: InputMaybe<Scalars['Boolean']['input']>;
  progressBlock?: InputMaybe<Scalars['Int']['input']>;
  readyAt?: InputMaybe<Scalars['timestamptz']['input']>;
  sourceBlock?: InputMaybe<Scalars['Int']['input']>;
  startBlock?: InputMaybe<Scalars['Int']['input']>;
};

/** Boolean expression to compare columns of type "bigint". All fields are combined with logical 'AND'. */
export type Bigint_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['bigint']['input']>;
  _gt?: InputMaybe<Scalars['bigint']['input']>;
  _gte?: InputMaybe<Scalars['bigint']['input']>;
  _in?: InputMaybe<Array<Scalars['bigint']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['bigint']['input']>;
  _lte?: InputMaybe<Scalars['bigint']['input']>;
  _neq?: InputMaybe<Scalars['bigint']['input']>;
  _nin?: InputMaybe<Array<Scalars['bigint']['input']>>;
};

/** columns and relationships of "chain_metadata" */
export type Chain_Metadata = {
  __typename?: 'chain_metadata';
  block_height?: Maybe<Scalars['Int']['output']>;
  chain_id?: Maybe<Scalars['Int']['output']>;
  end_block?: Maybe<Scalars['Int']['output']>;
  first_event_block_number?: Maybe<Scalars['Int']['output']>;
  is_hyper_sync?: Maybe<Scalars['Boolean']['output']>;
  latest_fetched_block_number?: Maybe<Scalars['Int']['output']>;
  latest_processed_block?: Maybe<Scalars['Int']['output']>;
  num_batches_fetched?: Maybe<Scalars['Int']['output']>;
  num_events_processed?: Maybe<Scalars['Float']['output']>;
  start_block?: Maybe<Scalars['Int']['output']>;
  timestamp_caught_up_to_head_or_endblock?: Maybe<Scalars['timestamptz']['output']>;
};

/** Boolean expression to filter rows from the table "chain_metadata". All fields are combined with a logical 'AND'. */
export type Chain_Metadata_Bool_Exp = {
  _and?: InputMaybe<Array<Chain_Metadata_Bool_Exp>>;
  _not?: InputMaybe<Chain_Metadata_Bool_Exp>;
  _or?: InputMaybe<Array<Chain_Metadata_Bool_Exp>>;
  block_height?: InputMaybe<Int_Comparison_Exp>;
  chain_id?: InputMaybe<Int_Comparison_Exp>;
  end_block?: InputMaybe<Int_Comparison_Exp>;
  first_event_block_number?: InputMaybe<Int_Comparison_Exp>;
  is_hyper_sync?: InputMaybe<Boolean_Comparison_Exp>;
  latest_fetched_block_number?: InputMaybe<Int_Comparison_Exp>;
  latest_processed_block?: InputMaybe<Int_Comparison_Exp>;
  num_batches_fetched?: InputMaybe<Int_Comparison_Exp>;
  num_events_processed?: InputMaybe<Float_Comparison_Exp>;
  start_block?: InputMaybe<Int_Comparison_Exp>;
  timestamp_caught_up_to_head_or_endblock?: InputMaybe<Timestamptz_Comparison_Exp>;
};

/** Ordering options when selecting data from "chain_metadata". */
export type Chain_Metadata_Order_By = {
  block_height?: InputMaybe<Order_By>;
  chain_id?: InputMaybe<Order_By>;
  end_block?: InputMaybe<Order_By>;
  first_event_block_number?: InputMaybe<Order_By>;
  is_hyper_sync?: InputMaybe<Order_By>;
  latest_fetched_block_number?: InputMaybe<Order_By>;
  latest_processed_block?: InputMaybe<Order_By>;
  num_batches_fetched?: InputMaybe<Order_By>;
  num_events_processed?: InputMaybe<Order_By>;
  start_block?: InputMaybe<Order_By>;
  timestamp_caught_up_to_head_or_endblock?: InputMaybe<Order_By>;
};

/** select columns of table "chain_metadata" */
export enum Chain_Metadata_Select_Column {
  /** column name */
  BlockHeight = 'block_height',
  /** column name */
  ChainId = 'chain_id',
  /** column name */
  EndBlock = 'end_block',
  /** column name */
  FirstEventBlockNumber = 'first_event_block_number',
  /** column name */
  IsHyperSync = 'is_hyper_sync',
  /** column name */
  LatestFetchedBlockNumber = 'latest_fetched_block_number',
  /** column name */
  LatestProcessedBlock = 'latest_processed_block',
  /** column name */
  NumBatchesFetched = 'num_batches_fetched',
  /** column name */
  NumEventsProcessed = 'num_events_processed',
  /** column name */
  StartBlock = 'start_block',
  /** column name */
  TimestampCaughtUpToHeadOrEndblock = 'timestamp_caught_up_to_head_or_endblock'
}

/** Streaming cursor of the table "chain_metadata" */
export type Chain_Metadata_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Chain_Metadata_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Chain_Metadata_Stream_Cursor_Value_Input = {
  block_height?: InputMaybe<Scalars['Int']['input']>;
  chain_id?: InputMaybe<Scalars['Int']['input']>;
  end_block?: InputMaybe<Scalars['Int']['input']>;
  first_event_block_number?: InputMaybe<Scalars['Int']['input']>;
  is_hyper_sync?: InputMaybe<Scalars['Boolean']['input']>;
  latest_fetched_block_number?: InputMaybe<Scalars['Int']['input']>;
  latest_processed_block?: InputMaybe<Scalars['Int']['input']>;
  num_batches_fetched?: InputMaybe<Scalars['Int']['input']>;
  num_events_processed?: InputMaybe<Scalars['Float']['input']>;
  start_block?: InputMaybe<Scalars['Int']['input']>;
  timestamp_caught_up_to_head_or_endblock?: InputMaybe<Scalars['timestamptz']['input']>;
};

/** ordering argument of a cursor */
export enum Cursor_Ordering {
  /** ascending ordering of the cursor */
  Asc = 'ASC',
  /** descending ordering of the cursor */
  Desc = 'DESC'
}

/** Boolean expression to compare columns of type "groupstatus". All fields are combined with logical 'AND'. */
export type Groupstatus_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['groupstatus']['input']>;
  _gt?: InputMaybe<Scalars['groupstatus']['input']>;
  _gte?: InputMaybe<Scalars['groupstatus']['input']>;
  _in?: InputMaybe<Array<Scalars['groupstatus']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['groupstatus']['input']>;
  _lte?: InputMaybe<Scalars['groupstatus']['input']>;
  _neq?: InputMaybe<Scalars['groupstatus']['input']>;
  _nin?: InputMaybe<Array<Scalars['groupstatus']['input']>>;
};

export type Jsonb_Cast_Exp = {
  String?: InputMaybe<String_Comparison_Exp>;
};

/** Boolean expression to compare columns of type "jsonb". All fields are combined with logical 'AND'. */
export type Jsonb_Comparison_Exp = {
  _cast?: InputMaybe<Jsonb_Cast_Exp>;
  /** is the column contained in the given json value */
  _contained_in?: InputMaybe<Scalars['jsonb']['input']>;
  /** does the column contain the given json value at the top level */
  _contains?: InputMaybe<Scalars['jsonb']['input']>;
  _eq?: InputMaybe<Scalars['jsonb']['input']>;
  _gt?: InputMaybe<Scalars['jsonb']['input']>;
  _gte?: InputMaybe<Scalars['jsonb']['input']>;
  /** does the string exist as a top-level key in the column */
  _has_key?: InputMaybe<Scalars['String']['input']>;
  /** do all of these strings exist as top-level keys in the column */
  _has_keys_all?: InputMaybe<Array<Scalars['String']['input']>>;
  /** do any of these strings exist as top-level keys in the column */
  _has_keys_any?: InputMaybe<Array<Scalars['String']['input']>>;
  _in?: InputMaybe<Array<Scalars['jsonb']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['jsonb']['input']>;
  _lte?: InputMaybe<Scalars['jsonb']['input']>;
  _neq?: InputMaybe<Scalars['jsonb']['input']>;
  _nin?: InputMaybe<Array<Scalars['jsonb']['input']>>;
};

/** Boolean expression to compare columns of type "numeric". All fields are combined with logical 'AND'. */
export type Numeric_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['numeric']['input']>;
  _gt?: InputMaybe<Scalars['numeric']['input']>;
  _gte?: InputMaybe<Scalars['numeric']['input']>;
  _in?: InputMaybe<Array<Scalars['numeric']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['numeric']['input']>;
  _lte?: InputMaybe<Scalars['numeric']['input']>;
  _neq?: InputMaybe<Scalars['numeric']['input']>;
  _nin?: InputMaybe<Array<Scalars['numeric']['input']>>;
};

/** column ordering options */
export enum Order_By {
  /** in ascending order, nulls last */
  Asc = 'asc',
  /** in ascending order, nulls first */
  AscNullsFirst = 'asc_nulls_first',
  /** in ascending order, nulls last */
  AscNullsLast = 'asc_nulls_last',
  /** in descending order, nulls first */
  Desc = 'desc',
  /** in descending order, nulls first */
  DescNullsFirst = 'desc_nulls_first',
  /** in descending order, nulls last */
  DescNullsLast = 'desc_nulls_last'
}

export type Query_Root = {
  __typename?: 'query_root';
  /** fetch data from the table: "ChildMarket" */
  ChildMarket: Array<ChildMarket>;
  /** fetch data from the table: "ChildMarket" using primary key columns */
  ChildMarket_by_pk?: Maybe<ChildMarket>;
  /** fetch data from the table: "Executor" */
  Executor: Array<Executor>;
  /** fetch data from the table: "Executor" using primary key columns */
  Executor_by_pk?: Maybe<Executor>;
  /** fetch data from the table: "GroupPrediction" */
  GroupPrediction: Array<GroupPrediction>;
  /** fetch data from the table: "GroupPredictionCursor" */
  GroupPredictionCursor: Array<GroupPredictionCursor>;
  /** fetch data from the table: "GroupPredictionCursor" using primary key columns */
  GroupPredictionCursor_by_pk?: Maybe<GroupPredictionCursor>;
  /** fetch data from the table: "GroupPrediction" using primary key columns */
  GroupPrediction_by_pk?: Maybe<GroupPrediction>;
  /** fetch data from the table: "MarketCondition" */
  MarketCondition: Array<MarketCondition>;
  /** fetch data from the table: "MarketCondition" using primary key columns */
  MarketCondition_by_pk?: Maybe<MarketCondition>;
  /** fetch data from the table: "ParentOutcomeToken" */
  ParentOutcomeToken: Array<ParentOutcomeToken>;
  /** fetch data from the table: "ParentOutcomeToken" using primary key columns */
  ParentOutcomeToken_by_pk?: Maybe<ParentOutcomeToken>;
  /** fetch data from the table: "Pool" */
  Pool: Array<Pool>;
  /** fetch data from the table: "PoolWithdrawal" */
  PoolWithdrawal: Array<PoolWithdrawal>;
  /** fetch data from the table: "PoolWithdrawal" using primary key columns */
  PoolWithdrawal_by_pk?: Maybe<PoolWithdrawal>;
  /** fetch data from the table: "Pool" using primary key columns */
  Pool_by_pk?: Maybe<Pool>;
  /** fetch data from the table: "Position" */
  Position: Array<Position>;
  /** fetch data from the table: "Position" using primary key columns */
  Position_by_pk?: Maybe<Position>;
  /** fetch data from the table: "Prediction" */
  Prediction: Array<Prediction>;
  /** fetch data from the table: "Prediction" using primary key columns */
  Prediction_by_pk?: Maybe<Prediction>;
  /** fetch data from the table: "Redeem" */
  Redeem: Array<Redeem>;
  /** fetch data from the table: "RedeemPull" */
  RedeemPull: Array<RedeemPull>;
  /** fetch data from the table: "RedeemPull" using primary key columns */
  RedeemPull_by_pk?: Maybe<RedeemPull>;
  /** fetch data from the table: "Redeem" using primary key columns */
  Redeem_by_pk?: Maybe<Redeem>;
  /** fetch data from the table: "ResolvedCondition" */
  ResolvedCondition: Array<ResolvedCondition>;
  /** fetch data from the table: "ResolvedCondition" using primary key columns */
  ResolvedCondition_by_pk?: Maybe<ResolvedCondition>;
  /** fetch data from the table: "Session" */
  Session: Array<Session>;
  /** fetch data from the table: "SessionCounter" */
  SessionCounter: Array<SessionCounter>;
  /** fetch data from the table: "SessionCounter" using primary key columns */
  SessionCounter_by_pk?: Maybe<SessionCounter>;
  /** fetch data from the table: "SessionGroup" */
  SessionGroup: Array<SessionGroup>;
  /** fetch data from the table: "SessionGroup" using primary key columns */
  SessionGroup_by_pk?: Maybe<SessionGroup>;
  /** fetch data from the table: "SessionMove" */
  SessionMove: Array<SessionMove>;
  /** fetch data from the table: "SessionMove" using primary key columns */
  SessionMove_by_pk?: Maybe<SessionMove>;
  /** fetch data from the table: "Session" using primary key columns */
  Session_by_pk?: Maybe<Session>;
  /** fetch data from the table: "Swap" */
  Swap: Array<Swap>;
  /** fetch data from the table: "Swap" using primary key columns */
  Swap_by_pk?: Maybe<Swap>;
  /** fetch data from the table: "Token" */
  Token: Array<Token>;
  /** fetch data from the table: "Token" using primary key columns */
  Token_by_pk?: Maybe<Token>;
  /** fetch data from the table: "Transfer" */
  Transfer: Array<Transfer>;
  /** fetch data from the table: "Transfer" using primary key columns */
  Transfer_by_pk?: Maybe<Transfer>;
  /** fetch data from the table: "UncostedHolding" */
  UncostedHolding: Array<UncostedHolding>;
  /** fetch data from the table: "UncostedHolding" using primary key columns */
  UncostedHolding_by_pk?: Maybe<UncostedHolding>;
  /** fetch data from the table: "_meta" */
  _meta: Array<_Meta>;
  /** fetch data from the table: "chain_metadata" */
  chain_metadata: Array<Chain_Metadata>;
  /** fetch data from the table: "raw_events" */
  raw_events: Array<Raw_Events>;
  /** fetch data from the table: "raw_events" using primary key columns */
  raw_events_by_pk?: Maybe<Raw_Events>;
};


export type Query_RootChildMarketArgs = {
  distinct_on?: InputMaybe<Array<ChildMarket_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<ChildMarket_Order_By>>;
  where?: InputMaybe<ChildMarket_Bool_Exp>;
};


export type Query_RootChildMarket_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootExecutorArgs = {
  distinct_on?: InputMaybe<Array<Executor_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Executor_Order_By>>;
  where?: InputMaybe<Executor_Bool_Exp>;
};


export type Query_RootExecutor_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootGroupPredictionArgs = {
  distinct_on?: InputMaybe<Array<GroupPrediction_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<GroupPrediction_Order_By>>;
  where?: InputMaybe<GroupPrediction_Bool_Exp>;
};


export type Query_RootGroupPredictionCursorArgs = {
  distinct_on?: InputMaybe<Array<GroupPredictionCursor_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<GroupPredictionCursor_Order_By>>;
  where?: InputMaybe<GroupPredictionCursor_Bool_Exp>;
};


export type Query_RootGroupPredictionCursor_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootGroupPrediction_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootMarketConditionArgs = {
  distinct_on?: InputMaybe<Array<MarketCondition_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<MarketCondition_Order_By>>;
  where?: InputMaybe<MarketCondition_Bool_Exp>;
};


export type Query_RootMarketCondition_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootParentOutcomeTokenArgs = {
  distinct_on?: InputMaybe<Array<ParentOutcomeToken_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<ParentOutcomeToken_Order_By>>;
  where?: InputMaybe<ParentOutcomeToken_Bool_Exp>;
};


export type Query_RootParentOutcomeToken_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootPoolArgs = {
  distinct_on?: InputMaybe<Array<Pool_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Pool_Order_By>>;
  where?: InputMaybe<Pool_Bool_Exp>;
};


export type Query_RootPoolWithdrawalArgs = {
  distinct_on?: InputMaybe<Array<PoolWithdrawal_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<PoolWithdrawal_Order_By>>;
  where?: InputMaybe<PoolWithdrawal_Bool_Exp>;
};


export type Query_RootPoolWithdrawal_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootPool_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootPositionArgs = {
  distinct_on?: InputMaybe<Array<Position_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Position_Order_By>>;
  where?: InputMaybe<Position_Bool_Exp>;
};


export type Query_RootPosition_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootPredictionArgs = {
  distinct_on?: InputMaybe<Array<Prediction_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Prediction_Order_By>>;
  where?: InputMaybe<Prediction_Bool_Exp>;
};


export type Query_RootPrediction_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootRedeemArgs = {
  distinct_on?: InputMaybe<Array<Redeem_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Redeem_Order_By>>;
  where?: InputMaybe<Redeem_Bool_Exp>;
};


export type Query_RootRedeemPullArgs = {
  distinct_on?: InputMaybe<Array<RedeemPull_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<RedeemPull_Order_By>>;
  where?: InputMaybe<RedeemPull_Bool_Exp>;
};


export type Query_RootRedeemPull_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootRedeem_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootResolvedConditionArgs = {
  distinct_on?: InputMaybe<Array<ResolvedCondition_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<ResolvedCondition_Order_By>>;
  where?: InputMaybe<ResolvedCondition_Bool_Exp>;
};


export type Query_RootResolvedCondition_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootSessionArgs = {
  distinct_on?: InputMaybe<Array<Session_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Session_Order_By>>;
  where?: InputMaybe<Session_Bool_Exp>;
};


export type Query_RootSessionCounterArgs = {
  distinct_on?: InputMaybe<Array<SessionCounter_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<SessionCounter_Order_By>>;
  where?: InputMaybe<SessionCounter_Bool_Exp>;
};


export type Query_RootSessionCounter_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootSessionGroupArgs = {
  distinct_on?: InputMaybe<Array<SessionGroup_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<SessionGroup_Order_By>>;
  where?: InputMaybe<SessionGroup_Bool_Exp>;
};


export type Query_RootSessionGroup_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootSessionMoveArgs = {
  distinct_on?: InputMaybe<Array<SessionMove_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<SessionMove_Order_By>>;
  where?: InputMaybe<SessionMove_Bool_Exp>;
};


export type Query_RootSessionMove_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootSession_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootSwapArgs = {
  distinct_on?: InputMaybe<Array<Swap_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Swap_Order_By>>;
  where?: InputMaybe<Swap_Bool_Exp>;
};


export type Query_RootSwap_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootTokenArgs = {
  distinct_on?: InputMaybe<Array<Token_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Token_Order_By>>;
  where?: InputMaybe<Token_Bool_Exp>;
};


export type Query_RootToken_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootTransferArgs = {
  distinct_on?: InputMaybe<Array<Transfer_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Transfer_Order_By>>;
  where?: InputMaybe<Transfer_Bool_Exp>;
};


export type Query_RootTransfer_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_RootUncostedHoldingArgs = {
  distinct_on?: InputMaybe<Array<UncostedHolding_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<UncostedHolding_Order_By>>;
  where?: InputMaybe<UncostedHolding_Bool_Exp>;
};


export type Query_RootUncostedHolding_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Query_Root_MetaArgs = {
  distinct_on?: InputMaybe<Array<_Meta_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<_Meta_Order_By>>;
  where?: InputMaybe<_Meta_Bool_Exp>;
};


export type Query_RootChain_MetadataArgs = {
  distinct_on?: InputMaybe<Array<Chain_Metadata_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Chain_Metadata_Order_By>>;
  where?: InputMaybe<Chain_Metadata_Bool_Exp>;
};


export type Query_RootRaw_EventsArgs = {
  distinct_on?: InputMaybe<Array<Raw_Events_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Raw_Events_Order_By>>;
  where?: InputMaybe<Raw_Events_Bool_Exp>;
};


export type Query_RootRaw_Events_By_PkArgs = {
  serial: Scalars['bigint']['input'];
};

/** columns and relationships of "raw_events" */
export type Raw_Events = {
  __typename?: 'raw_events';
  block_fields: Scalars['jsonb']['output'];
  block_hash: Scalars['String']['output'];
  block_number: Scalars['Int']['output'];
  block_timestamp: Scalars['Int']['output'];
  chain_id: Scalars['Int']['output'];
  contract_name: Scalars['String']['output'];
  event_id: Scalars['bigint']['output'];
  event_name: Scalars['String']['output'];
  log_index: Scalars['Int']['output'];
  params: Scalars['jsonb']['output'];
  serial: Scalars['bigint']['output'];
  src_address: Scalars['String']['output'];
  transaction_fields: Scalars['jsonb']['output'];
};


/** columns and relationships of "raw_events" */
export type Raw_EventsBlock_FieldsArgs = {
  path?: InputMaybe<Scalars['String']['input']>;
};


/** columns and relationships of "raw_events" */
export type Raw_EventsParamsArgs = {
  path?: InputMaybe<Scalars['String']['input']>;
};


/** columns and relationships of "raw_events" */
export type Raw_EventsTransaction_FieldsArgs = {
  path?: InputMaybe<Scalars['String']['input']>;
};

/** Boolean expression to filter rows from the table "raw_events". All fields are combined with a logical 'AND'. */
export type Raw_Events_Bool_Exp = {
  _and?: InputMaybe<Array<Raw_Events_Bool_Exp>>;
  _not?: InputMaybe<Raw_Events_Bool_Exp>;
  _or?: InputMaybe<Array<Raw_Events_Bool_Exp>>;
  block_fields?: InputMaybe<Jsonb_Comparison_Exp>;
  block_hash?: InputMaybe<String_Comparison_Exp>;
  block_number?: InputMaybe<Int_Comparison_Exp>;
  block_timestamp?: InputMaybe<Int_Comparison_Exp>;
  chain_id?: InputMaybe<Int_Comparison_Exp>;
  contract_name?: InputMaybe<String_Comparison_Exp>;
  event_id?: InputMaybe<Bigint_Comparison_Exp>;
  event_name?: InputMaybe<String_Comparison_Exp>;
  log_index?: InputMaybe<Int_Comparison_Exp>;
  params?: InputMaybe<Jsonb_Comparison_Exp>;
  serial?: InputMaybe<Bigint_Comparison_Exp>;
  src_address?: InputMaybe<String_Comparison_Exp>;
  transaction_fields?: InputMaybe<Jsonb_Comparison_Exp>;
};

/** Ordering options when selecting data from "raw_events". */
export type Raw_Events_Order_By = {
  block_fields?: InputMaybe<Order_By>;
  block_hash?: InputMaybe<Order_By>;
  block_number?: InputMaybe<Order_By>;
  block_timestamp?: InputMaybe<Order_By>;
  chain_id?: InputMaybe<Order_By>;
  contract_name?: InputMaybe<Order_By>;
  event_id?: InputMaybe<Order_By>;
  event_name?: InputMaybe<Order_By>;
  log_index?: InputMaybe<Order_By>;
  params?: InputMaybe<Order_By>;
  serial?: InputMaybe<Order_By>;
  src_address?: InputMaybe<Order_By>;
  transaction_fields?: InputMaybe<Order_By>;
};

/** select columns of table "raw_events" */
export enum Raw_Events_Select_Column {
  /** column name */
  BlockFields = 'block_fields',
  /** column name */
  BlockHash = 'block_hash',
  /** column name */
  BlockNumber = 'block_number',
  /** column name */
  BlockTimestamp = 'block_timestamp',
  /** column name */
  ChainId = 'chain_id',
  /** column name */
  ContractName = 'contract_name',
  /** column name */
  EventId = 'event_id',
  /** column name */
  EventName = 'event_name',
  /** column name */
  LogIndex = 'log_index',
  /** column name */
  Params = 'params',
  /** column name */
  Serial = 'serial',
  /** column name */
  SrcAddress = 'src_address',
  /** column name */
  TransactionFields = 'transaction_fields'
}

/** Streaming cursor of the table "raw_events" */
export type Raw_Events_Stream_Cursor_Input = {
  /** Stream column input with initial value */
  initial_value: Raw_Events_Stream_Cursor_Value_Input;
  /** cursor ordering */
  ordering?: InputMaybe<Cursor_Ordering>;
};

/** Initial value of the column from where the streaming should start */
export type Raw_Events_Stream_Cursor_Value_Input = {
  block_fields?: InputMaybe<Scalars['jsonb']['input']>;
  block_hash?: InputMaybe<Scalars['String']['input']>;
  block_number?: InputMaybe<Scalars['Int']['input']>;
  block_timestamp?: InputMaybe<Scalars['Int']['input']>;
  chain_id?: InputMaybe<Scalars['Int']['input']>;
  contract_name?: InputMaybe<Scalars['String']['input']>;
  event_id?: InputMaybe<Scalars['bigint']['input']>;
  event_name?: InputMaybe<Scalars['String']['input']>;
  log_index?: InputMaybe<Scalars['Int']['input']>;
  params?: InputMaybe<Scalars['jsonb']['input']>;
  serial?: InputMaybe<Scalars['bigint']['input']>;
  src_address?: InputMaybe<Scalars['String']['input']>;
  transaction_fields?: InputMaybe<Scalars['jsonb']['input']>;
};

export type Subscription_Root = {
  __typename?: 'subscription_root';
  /** fetch data from the table: "ChildMarket" */
  ChildMarket: Array<ChildMarket>;
  /** fetch data from the table: "ChildMarket" using primary key columns */
  ChildMarket_by_pk?: Maybe<ChildMarket>;
  /** fetch data from the table in a streaming manner: "ChildMarket" */
  ChildMarket_stream: Array<ChildMarket>;
  /** fetch data from the table: "Executor" */
  Executor: Array<Executor>;
  /** fetch data from the table: "Executor" using primary key columns */
  Executor_by_pk?: Maybe<Executor>;
  /** fetch data from the table in a streaming manner: "Executor" */
  Executor_stream: Array<Executor>;
  /** fetch data from the table: "GroupPrediction" */
  GroupPrediction: Array<GroupPrediction>;
  /** fetch data from the table: "GroupPredictionCursor" */
  GroupPredictionCursor: Array<GroupPredictionCursor>;
  /** fetch data from the table: "GroupPredictionCursor" using primary key columns */
  GroupPredictionCursor_by_pk?: Maybe<GroupPredictionCursor>;
  /** fetch data from the table in a streaming manner: "GroupPredictionCursor" */
  GroupPredictionCursor_stream: Array<GroupPredictionCursor>;
  /** fetch data from the table: "GroupPrediction" using primary key columns */
  GroupPrediction_by_pk?: Maybe<GroupPrediction>;
  /** fetch data from the table in a streaming manner: "GroupPrediction" */
  GroupPrediction_stream: Array<GroupPrediction>;
  /** fetch data from the table: "MarketCondition" */
  MarketCondition: Array<MarketCondition>;
  /** fetch data from the table: "MarketCondition" using primary key columns */
  MarketCondition_by_pk?: Maybe<MarketCondition>;
  /** fetch data from the table in a streaming manner: "MarketCondition" */
  MarketCondition_stream: Array<MarketCondition>;
  /** fetch data from the table: "ParentOutcomeToken" */
  ParentOutcomeToken: Array<ParentOutcomeToken>;
  /** fetch data from the table: "ParentOutcomeToken" using primary key columns */
  ParentOutcomeToken_by_pk?: Maybe<ParentOutcomeToken>;
  /** fetch data from the table in a streaming manner: "ParentOutcomeToken" */
  ParentOutcomeToken_stream: Array<ParentOutcomeToken>;
  /** fetch data from the table: "Pool" */
  Pool: Array<Pool>;
  /** fetch data from the table: "PoolWithdrawal" */
  PoolWithdrawal: Array<PoolWithdrawal>;
  /** fetch data from the table: "PoolWithdrawal" using primary key columns */
  PoolWithdrawal_by_pk?: Maybe<PoolWithdrawal>;
  /** fetch data from the table in a streaming manner: "PoolWithdrawal" */
  PoolWithdrawal_stream: Array<PoolWithdrawal>;
  /** fetch data from the table: "Pool" using primary key columns */
  Pool_by_pk?: Maybe<Pool>;
  /** fetch data from the table in a streaming manner: "Pool" */
  Pool_stream: Array<Pool>;
  /** fetch data from the table: "Position" */
  Position: Array<Position>;
  /** fetch data from the table: "Position" using primary key columns */
  Position_by_pk?: Maybe<Position>;
  /** fetch data from the table in a streaming manner: "Position" */
  Position_stream: Array<Position>;
  /** fetch data from the table: "Prediction" */
  Prediction: Array<Prediction>;
  /** fetch data from the table: "Prediction" using primary key columns */
  Prediction_by_pk?: Maybe<Prediction>;
  /** fetch data from the table in a streaming manner: "Prediction" */
  Prediction_stream: Array<Prediction>;
  /** fetch data from the table: "Redeem" */
  Redeem: Array<Redeem>;
  /** fetch data from the table: "RedeemPull" */
  RedeemPull: Array<RedeemPull>;
  /** fetch data from the table: "RedeemPull" using primary key columns */
  RedeemPull_by_pk?: Maybe<RedeemPull>;
  /** fetch data from the table in a streaming manner: "RedeemPull" */
  RedeemPull_stream: Array<RedeemPull>;
  /** fetch data from the table: "Redeem" using primary key columns */
  Redeem_by_pk?: Maybe<Redeem>;
  /** fetch data from the table in a streaming manner: "Redeem" */
  Redeem_stream: Array<Redeem>;
  /** fetch data from the table: "ResolvedCondition" */
  ResolvedCondition: Array<ResolvedCondition>;
  /** fetch data from the table: "ResolvedCondition" using primary key columns */
  ResolvedCondition_by_pk?: Maybe<ResolvedCondition>;
  /** fetch data from the table in a streaming manner: "ResolvedCondition" */
  ResolvedCondition_stream: Array<ResolvedCondition>;
  /** fetch data from the table: "Session" */
  Session: Array<Session>;
  /** fetch data from the table: "SessionCounter" */
  SessionCounter: Array<SessionCounter>;
  /** fetch data from the table: "SessionCounter" using primary key columns */
  SessionCounter_by_pk?: Maybe<SessionCounter>;
  /** fetch data from the table in a streaming manner: "SessionCounter" */
  SessionCounter_stream: Array<SessionCounter>;
  /** fetch data from the table: "SessionGroup" */
  SessionGroup: Array<SessionGroup>;
  /** fetch data from the table: "SessionGroup" using primary key columns */
  SessionGroup_by_pk?: Maybe<SessionGroup>;
  /** fetch data from the table in a streaming manner: "SessionGroup" */
  SessionGroup_stream: Array<SessionGroup>;
  /** fetch data from the table: "SessionMove" */
  SessionMove: Array<SessionMove>;
  /** fetch data from the table: "SessionMove" using primary key columns */
  SessionMove_by_pk?: Maybe<SessionMove>;
  /** fetch data from the table in a streaming manner: "SessionMove" */
  SessionMove_stream: Array<SessionMove>;
  /** fetch data from the table: "Session" using primary key columns */
  Session_by_pk?: Maybe<Session>;
  /** fetch data from the table in a streaming manner: "Session" */
  Session_stream: Array<Session>;
  /** fetch data from the table: "Swap" */
  Swap: Array<Swap>;
  /** fetch data from the table: "Swap" using primary key columns */
  Swap_by_pk?: Maybe<Swap>;
  /** fetch data from the table in a streaming manner: "Swap" */
  Swap_stream: Array<Swap>;
  /** fetch data from the table: "Token" */
  Token: Array<Token>;
  /** fetch data from the table: "Token" using primary key columns */
  Token_by_pk?: Maybe<Token>;
  /** fetch data from the table in a streaming manner: "Token" */
  Token_stream: Array<Token>;
  /** fetch data from the table: "Transfer" */
  Transfer: Array<Transfer>;
  /** fetch data from the table: "Transfer" using primary key columns */
  Transfer_by_pk?: Maybe<Transfer>;
  /** fetch data from the table in a streaming manner: "Transfer" */
  Transfer_stream: Array<Transfer>;
  /** fetch data from the table: "UncostedHolding" */
  UncostedHolding: Array<UncostedHolding>;
  /** fetch data from the table: "UncostedHolding" using primary key columns */
  UncostedHolding_by_pk?: Maybe<UncostedHolding>;
  /** fetch data from the table in a streaming manner: "UncostedHolding" */
  UncostedHolding_stream: Array<UncostedHolding>;
  /** fetch data from the table: "_meta" */
  _meta: Array<_Meta>;
  /** fetch data from the table in a streaming manner: "_meta" */
  _meta_stream: Array<_Meta>;
  /** fetch data from the table: "chain_metadata" */
  chain_metadata: Array<Chain_Metadata>;
  /** fetch data from the table in a streaming manner: "chain_metadata" */
  chain_metadata_stream: Array<Chain_Metadata>;
  /** fetch data from the table: "raw_events" */
  raw_events: Array<Raw_Events>;
  /** fetch data from the table: "raw_events" using primary key columns */
  raw_events_by_pk?: Maybe<Raw_Events>;
  /** fetch data from the table in a streaming manner: "raw_events" */
  raw_events_stream: Array<Raw_Events>;
};


export type Subscription_RootChildMarketArgs = {
  distinct_on?: InputMaybe<Array<ChildMarket_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<ChildMarket_Order_By>>;
  where?: InputMaybe<ChildMarket_Bool_Exp>;
};


export type Subscription_RootChildMarket_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootChildMarket_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<ChildMarket_Stream_Cursor_Input>>;
  where?: InputMaybe<ChildMarket_Bool_Exp>;
};


export type Subscription_RootExecutorArgs = {
  distinct_on?: InputMaybe<Array<Executor_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Executor_Order_By>>;
  where?: InputMaybe<Executor_Bool_Exp>;
};


export type Subscription_RootExecutor_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootExecutor_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Executor_Stream_Cursor_Input>>;
  where?: InputMaybe<Executor_Bool_Exp>;
};


export type Subscription_RootGroupPredictionArgs = {
  distinct_on?: InputMaybe<Array<GroupPrediction_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<GroupPrediction_Order_By>>;
  where?: InputMaybe<GroupPrediction_Bool_Exp>;
};


export type Subscription_RootGroupPredictionCursorArgs = {
  distinct_on?: InputMaybe<Array<GroupPredictionCursor_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<GroupPredictionCursor_Order_By>>;
  where?: InputMaybe<GroupPredictionCursor_Bool_Exp>;
};


export type Subscription_RootGroupPredictionCursor_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootGroupPredictionCursor_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<GroupPredictionCursor_Stream_Cursor_Input>>;
  where?: InputMaybe<GroupPredictionCursor_Bool_Exp>;
};


export type Subscription_RootGroupPrediction_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootGroupPrediction_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<GroupPrediction_Stream_Cursor_Input>>;
  where?: InputMaybe<GroupPrediction_Bool_Exp>;
};


export type Subscription_RootMarketConditionArgs = {
  distinct_on?: InputMaybe<Array<MarketCondition_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<MarketCondition_Order_By>>;
  where?: InputMaybe<MarketCondition_Bool_Exp>;
};


export type Subscription_RootMarketCondition_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootMarketCondition_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<MarketCondition_Stream_Cursor_Input>>;
  where?: InputMaybe<MarketCondition_Bool_Exp>;
};


export type Subscription_RootParentOutcomeTokenArgs = {
  distinct_on?: InputMaybe<Array<ParentOutcomeToken_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<ParentOutcomeToken_Order_By>>;
  where?: InputMaybe<ParentOutcomeToken_Bool_Exp>;
};


export type Subscription_RootParentOutcomeToken_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootParentOutcomeToken_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<ParentOutcomeToken_Stream_Cursor_Input>>;
  where?: InputMaybe<ParentOutcomeToken_Bool_Exp>;
};


export type Subscription_RootPoolArgs = {
  distinct_on?: InputMaybe<Array<Pool_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Pool_Order_By>>;
  where?: InputMaybe<Pool_Bool_Exp>;
};


export type Subscription_RootPoolWithdrawalArgs = {
  distinct_on?: InputMaybe<Array<PoolWithdrawal_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<PoolWithdrawal_Order_By>>;
  where?: InputMaybe<PoolWithdrawal_Bool_Exp>;
};


export type Subscription_RootPoolWithdrawal_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootPoolWithdrawal_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<PoolWithdrawal_Stream_Cursor_Input>>;
  where?: InputMaybe<PoolWithdrawal_Bool_Exp>;
};


export type Subscription_RootPool_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootPool_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Pool_Stream_Cursor_Input>>;
  where?: InputMaybe<Pool_Bool_Exp>;
};


export type Subscription_RootPositionArgs = {
  distinct_on?: InputMaybe<Array<Position_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Position_Order_By>>;
  where?: InputMaybe<Position_Bool_Exp>;
};


export type Subscription_RootPosition_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootPosition_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Position_Stream_Cursor_Input>>;
  where?: InputMaybe<Position_Bool_Exp>;
};


export type Subscription_RootPredictionArgs = {
  distinct_on?: InputMaybe<Array<Prediction_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Prediction_Order_By>>;
  where?: InputMaybe<Prediction_Bool_Exp>;
};


export type Subscription_RootPrediction_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootPrediction_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Prediction_Stream_Cursor_Input>>;
  where?: InputMaybe<Prediction_Bool_Exp>;
};


export type Subscription_RootRedeemArgs = {
  distinct_on?: InputMaybe<Array<Redeem_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Redeem_Order_By>>;
  where?: InputMaybe<Redeem_Bool_Exp>;
};


export type Subscription_RootRedeemPullArgs = {
  distinct_on?: InputMaybe<Array<RedeemPull_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<RedeemPull_Order_By>>;
  where?: InputMaybe<RedeemPull_Bool_Exp>;
};


export type Subscription_RootRedeemPull_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootRedeemPull_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<RedeemPull_Stream_Cursor_Input>>;
  where?: InputMaybe<RedeemPull_Bool_Exp>;
};


export type Subscription_RootRedeem_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootRedeem_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Redeem_Stream_Cursor_Input>>;
  where?: InputMaybe<Redeem_Bool_Exp>;
};


export type Subscription_RootResolvedConditionArgs = {
  distinct_on?: InputMaybe<Array<ResolvedCondition_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<ResolvedCondition_Order_By>>;
  where?: InputMaybe<ResolvedCondition_Bool_Exp>;
};


export type Subscription_RootResolvedCondition_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootResolvedCondition_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<ResolvedCondition_Stream_Cursor_Input>>;
  where?: InputMaybe<ResolvedCondition_Bool_Exp>;
};


export type Subscription_RootSessionArgs = {
  distinct_on?: InputMaybe<Array<Session_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Session_Order_By>>;
  where?: InputMaybe<Session_Bool_Exp>;
};


export type Subscription_RootSessionCounterArgs = {
  distinct_on?: InputMaybe<Array<SessionCounter_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<SessionCounter_Order_By>>;
  where?: InputMaybe<SessionCounter_Bool_Exp>;
};


export type Subscription_RootSessionCounter_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootSessionCounter_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<SessionCounter_Stream_Cursor_Input>>;
  where?: InputMaybe<SessionCounter_Bool_Exp>;
};


export type Subscription_RootSessionGroupArgs = {
  distinct_on?: InputMaybe<Array<SessionGroup_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<SessionGroup_Order_By>>;
  where?: InputMaybe<SessionGroup_Bool_Exp>;
};


export type Subscription_RootSessionGroup_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootSessionGroup_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<SessionGroup_Stream_Cursor_Input>>;
  where?: InputMaybe<SessionGroup_Bool_Exp>;
};


export type Subscription_RootSessionMoveArgs = {
  distinct_on?: InputMaybe<Array<SessionMove_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<SessionMove_Order_By>>;
  where?: InputMaybe<SessionMove_Bool_Exp>;
};


export type Subscription_RootSessionMove_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootSessionMove_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<SessionMove_Stream_Cursor_Input>>;
  where?: InputMaybe<SessionMove_Bool_Exp>;
};


export type Subscription_RootSession_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootSession_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Session_Stream_Cursor_Input>>;
  where?: InputMaybe<Session_Bool_Exp>;
};


export type Subscription_RootSwapArgs = {
  distinct_on?: InputMaybe<Array<Swap_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Swap_Order_By>>;
  where?: InputMaybe<Swap_Bool_Exp>;
};


export type Subscription_RootSwap_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootSwap_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Swap_Stream_Cursor_Input>>;
  where?: InputMaybe<Swap_Bool_Exp>;
};


export type Subscription_RootTokenArgs = {
  distinct_on?: InputMaybe<Array<Token_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Token_Order_By>>;
  where?: InputMaybe<Token_Bool_Exp>;
};


export type Subscription_RootToken_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootToken_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Token_Stream_Cursor_Input>>;
  where?: InputMaybe<Token_Bool_Exp>;
};


export type Subscription_RootTransferArgs = {
  distinct_on?: InputMaybe<Array<Transfer_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Transfer_Order_By>>;
  where?: InputMaybe<Transfer_Bool_Exp>;
};


export type Subscription_RootTransfer_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootTransfer_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Transfer_Stream_Cursor_Input>>;
  where?: InputMaybe<Transfer_Bool_Exp>;
};


export type Subscription_RootUncostedHoldingArgs = {
  distinct_on?: InputMaybe<Array<UncostedHolding_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<UncostedHolding_Order_By>>;
  where?: InputMaybe<UncostedHolding_Bool_Exp>;
};


export type Subscription_RootUncostedHolding_By_PkArgs = {
  id: Scalars['String']['input'];
};


export type Subscription_RootUncostedHolding_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<UncostedHolding_Stream_Cursor_Input>>;
  where?: InputMaybe<UncostedHolding_Bool_Exp>;
};


export type Subscription_Root_MetaArgs = {
  distinct_on?: InputMaybe<Array<_Meta_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<_Meta_Order_By>>;
  where?: InputMaybe<_Meta_Bool_Exp>;
};


export type Subscription_Root_Meta_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<_Meta_Stream_Cursor_Input>>;
  where?: InputMaybe<_Meta_Bool_Exp>;
};


export type Subscription_RootChain_MetadataArgs = {
  distinct_on?: InputMaybe<Array<Chain_Metadata_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Chain_Metadata_Order_By>>;
  where?: InputMaybe<Chain_Metadata_Bool_Exp>;
};


export type Subscription_RootChain_Metadata_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Chain_Metadata_Stream_Cursor_Input>>;
  where?: InputMaybe<Chain_Metadata_Bool_Exp>;
};


export type Subscription_RootRaw_EventsArgs = {
  distinct_on?: InputMaybe<Array<Raw_Events_Select_Column>>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
  order_by?: InputMaybe<Array<Raw_Events_Order_By>>;
  where?: InputMaybe<Raw_Events_Bool_Exp>;
};


export type Subscription_RootRaw_Events_By_PkArgs = {
  serial: Scalars['bigint']['input'];
};


export type Subscription_RootRaw_Events_StreamArgs = {
  batch_size: Scalars['Int']['input'];
  cursor: Array<InputMaybe<Raw_Events_Stream_Cursor_Input>>;
  where?: InputMaybe<Raw_Events_Bool_Exp>;
};

/** Boolean expression to compare columns of type "timestamptz". All fields are combined with logical 'AND'. */
export type Timestamptz_Comparison_Exp = {
  _eq?: InputMaybe<Scalars['timestamptz']['input']>;
  _gt?: InputMaybe<Scalars['timestamptz']['input']>;
  _gte?: InputMaybe<Scalars['timestamptz']['input']>;
  _in?: InputMaybe<Array<Scalars['timestamptz']['input']>>;
  _is_null?: InputMaybe<Scalars['Boolean']['input']>;
  _lt?: InputMaybe<Scalars['timestamptz']['input']>;
  _lte?: InputMaybe<Scalars['timestamptz']['input']>;
  _neq?: InputMaybe<Scalars['timestamptz']['input']>;
  _nin?: InputMaybe<Array<Scalars['timestamptz']['input']>>;
};

export type RealisedPnlQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
  account: Scalars['String']['input'];
}>;


export type RealisedPnlQuery = { __typename?: 'query_root', SessionMove: Array<{ __typename?: 'SessionMove', token: string, amount: string, cost: string, transactionHash: string }>, Redeem: Array<{ __typename?: 'Redeem', account: string, childMarket_id?: string | null, parentOutcomeIndex: string, payout: string, transactionHash: string }> };

export type SessionIndexedQueryVariables = Exact<{
  id: Scalars['String']['input'];
}>;


export type SessionIndexedQuery = { __typename?: 'query_root', Session: Array<{ __typename?: 'Session', id: string, children: Array<{ __typename?: 'ChildMarket', id: string }> }> };

export type SessionByMetadataQueryVariables = Exact<{
  deployer: Scalars['String']['input'];
  metadataUri: Scalars['String']['input'];
  since: Scalars['numeric']['input'];
}>;


export type SessionByMetadataQuery = { __typename?: 'query_root', Session: Array<{ __typename?: 'Session', sessionId: string, parentMarket: string, transactionHash: string, children: Array<{ __typename?: 'ChildMarket', id: string, parentOutcomeIndex: string, transactionHash: string }> }>, chain_metadata: Array<{ __typename?: 'chain_metadata', latest_processed_block?: number | null, block_height?: number | null }> };

export type GroupTradeKeysQueryVariables = Exact<{
  entries: GroupPrediction_Bool_Exp;
  sessions: Array<Scalars['String']['input']> | Scalars['String']['input'];
  entryOffset: Scalars['Int']['input'];
  externalOffset: Scalars['Int']['input'];
  limit: Scalars['Int']['input'];
  externalLimit: Scalars['Int']['input'];
}>;


export type GroupTradeKeysQuery = { __typename?: 'query_root', GroupPrediction: Array<{ __typename?: 'GroupPrediction', id: string, blockNumber: string, timestamp: string, executor_id: string, transactionHashes: Array<string>, executor?: { __typename?: 'Executor', owner: string } | null }>, Swap: Array<{ __typename?: 'Swap', blockNumber: string, transactionHash: string }> };

export type GroupTradeRowsQueryVariables = Exact<{
  entries: Array<Scalars['String']['input']> | Scalars['String']['input'];
  sessions: Array<Scalars['String']['input']> | Scalars['String']['input'];
  predictionTxs: Array<Scalars['String']['input']> | Scalars['String']['input'];
  externalTxs: Array<Scalars['String']['input']> | Scalars['String']['input'];
  routers: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type GroupTradeRowsQuery = { __typename?: 'query_root', Prediction: Array<{ __typename?: 'Prediction', groupPrediction_id?: string | null, transactionHash: string, blockNumber: string, timestamp: string, childMarket_id: string, executor_id: string, downDelta: string, upDelta: string, downBalance: string, upBalance: string, downSwapUnderlying: string, downSwapTokens: string, upSwapUnderlying: string, upSwapTokens: string, downAvgPrice?: string | null, upAvgPrice?: string | null, downPriceBefore?: string | null, downPriceAfter?: string | null, upPriceBefore?: string | null, upPriceAfter?: string | null, childMarket?: { __typename?: 'ChildMarket', session_id: string, downToken: string, upToken: string } | null, executor?: { __typename?: 'Executor', owner: string } | null }>, predictionSwaps: Array<{ __typename?: 'Swap', transactionHash: string, executor_id?: string | null, childMarket_id: string, logIndex: number, outcomeAmount: string, underlyingAmount: string, pool?: { __typename?: 'Pool', outcomeIndex: number } | null }>, externalSwaps: Array<{ __typename?: 'Swap', transactionHash: string, blockNumber: string, timestamp: string, sender?: string | null, childMarket_id: string, outcomeAmount: string, underlyingAmount: string, pool?: { __typename?: 'Pool', outcomeIndex: number } | null }>, Transfer: Array<{ __typename?: 'Transfer', id: string, transactionHash: string, executor_id: string, token: string, amount: string }> };

export type IndexerHeightQueryVariables = Exact<{ [key: string]: never; }>;


export type IndexerHeightQuery = { __typename?: 'query_root', chain_metadata: Array<{ __typename?: 'chain_metadata', latest_processed_block?: number | null, block_height?: number | null }> };

export type SessionDetailQueryVariables = Exact<{
  parentMarket: Scalars['String']['input'];
}>;


export type SessionDetailQuery = { __typename?: 'query_root', Session: Array<{ __typename?: 'Session', id: string, parentMarket: string, deployer: string, marketName: string, title?: string | null, description?: string | null, icon?: string | null, heroImage?: string | null, itemName?: string | null, itemNamePlural?: string | null, metadataResolved: boolean, outcomeCount: string, deployedChildCount: string, invalidToken?: string | null, collateralToken?: string | null, collateralDecimals?: number | null, collateralSymbol?: string | null, openedAt: string, completedAt: string, openingTime?: string | null, blocks: unknown, children: Array<{ __typename?: 'ChildMarket', id: string, parentOutcomeIndex: string, parentOutcome: string, marketName: string, lowerBound: string, upperBound: string, displayName?: string | null, color?: string | null, blocks: unknown, upToken: string, downToken: string, invalidToken: string, underlyingToken: string }> }> };

export type SessionChartQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
  upOutcome: Scalars['Int']['input'];
}>;


export type SessionChartQuery = { __typename?: 'query_root', Pool: Array<{ __typename?: 'Pool', id: string, childMarket_id: string, outcomeIsToken0: boolean, underlyingPerOutcome?: string | null, updatedAt: string, swaps: Array<{ __typename?: 'Swap', underlyingPerOutcomeAfter?: string | null, timestamp: string }>, firstSwap: Array<{ __typename?: 'Swap', priceBefore: string }> }> };

export type SessionGroupMembersQueryVariables = Exact<{
  id: Scalars['String']['input'];
}>;


export type SessionGroupMembersQuery = { __typename?: 'query_root', SessionGroup: Array<{ __typename?: 'SessionGroup', id: string, title: string, sessions: Array<{ __typename?: 'Session', id: string, parentMarket: string }> }> };

export type SessionLedgerQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
  account: Scalars['String']['input'];
}>;


export type SessionLedgerQuery = { __typename?: 'query_root', SessionMove: Array<{ __typename?: 'SessionMove', token: string, amount: string, cost: string }> };

export type SessionMetadataQueryVariables = Exact<{
  parentMarket: Scalars['String']['input'];
}>;


export type SessionMetadataQuery = { __typename?: 'query_root', Session: Array<{ __typename?: 'Session', id: string, parentMarket: string, deployer: string, marketName: string, title?: string | null, description?: string | null, icon?: string | null, heroImage?: string | null, openingTime?: string | null }> };

export type SessionPathsQueryVariables = Exact<{
  limit: Scalars['Int']['input'];
}>;


export type SessionPathsQuery = { __typename?: 'query_root', Session: Array<{ __typename?: 'Session', parentMarket: string }> };

export type SessionStatsQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
}>;


export type SessionStatsQuery = { __typename?: 'query_root', Prediction: Array<{ __typename?: 'Prediction', executor?: { __typename?: 'Executor', owner: string } | null }>, directSwaps: Array<{ __typename?: 'Swap', sender?: string | null }>, senderlessSwaps: Array<{ __typename?: 'Swap', executor?: { __typename?: 'Executor', owner: string } | null }>, Pool: Array<{ __typename?: 'Pool', id: string, childMarket_id: string, outcomeToken: string, underlyingToken: string, outcomeIndex: number, underlyingPerOutcome?: string | null, volumeUnderlying: string, volumeOutcome: string }> };

export type SessionTradeKeysQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
  predictionOffset: Scalars['Int']['input'];
  externalOffset: Scalars['Int']['input'];
  limit: Scalars['Int']['input'];
}>;


export type SessionTradeKeysQuery = { __typename?: 'query_root', Prediction: Array<{ __typename?: 'Prediction', blockNumber: string, transactionHash: string, executor_id: string }>, Swap: Array<{ __typename?: 'Swap', blockNumber: string, transactionHash: string }> };

export type SessionTradeRowsQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
  predictionTxs: Array<Scalars['String']['input']> | Scalars['String']['input'];
  externalTxs: Array<Scalars['String']['input']> | Scalars['String']['input'];
  routers: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type SessionTradeRowsQuery = { __typename?: 'query_root', Prediction: Array<{ __typename?: 'Prediction', transactionHash: string, blockNumber: string, timestamp: string, childMarket_id: string, executor_id: string, downDelta: string, upDelta: string, downBalance: string, upBalance: string, downSwapUnderlying: string, downSwapTokens: string, upSwapUnderlying: string, upSwapTokens: string, downAvgPrice?: string | null, upAvgPrice?: string | null, downPriceBefore?: string | null, downPriceAfter?: string | null, upPriceBefore?: string | null, upPriceAfter?: string | null, childMarket?: { __typename?: 'ChildMarket', downToken: string, upToken: string } | null, executor?: { __typename?: 'Executor', owner: string } | null }>, predictionSwaps: Array<{ __typename?: 'Swap', transactionHash: string, executor_id?: string | null, childMarket_id: string, logIndex: number, outcomeAmount: string, underlyingAmount: string, pool?: { __typename?: 'Pool', outcomeIndex: number } | null }>, externalSwaps: Array<{ __typename?: 'Swap', transactionHash: string, blockNumber: string, timestamp: string, sender?: string | null, childMarket_id: string, outcomeAmount: string, underlyingAmount: string, pool?: { __typename?: 'Pool', outcomeIndex: number } | null }>, Transfer: Array<{ __typename?: 'Transfer', id: string, transactionHash: string, executor_id: string, token: string, amount: string }> };

export type SessionsQueryVariables = Exact<{
  limit: Scalars['Int']['input'];
  offset: Scalars['Int']['input'];
  where: Session_Bool_Exp;
}>;


export type SessionsQuery = { __typename?: 'query_root', SessionCounter: Array<{ __typename?: 'SessionCounter', count: string }>, Session: Array<{ __typename?: 'Session', id: string, parentMarket: string, deployer: string, marketName: string, title?: string | null, description?: string | null, icon?: string | null, heroImage?: string | null, itemNamePlural?: string | null, outcomeCount: string, keyword: string, openingTime?: string | null }> };

export type LiquidSessionsQueryVariables = Exact<{
  where: Session_Bool_Exp;
}>;


export type LiquidSessionsQuery = { __typename?: 'query_root', Session: Array<{ __typename?: 'Session', id: string }> };

export type WalletTradesQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
  executor: Scalars['String']['input'];
  tokens: Array<Scalars['String']['input']> | Scalars['String']['input'];
  routers: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type WalletTradesQuery = { __typename?: 'query_root', Prediction: Array<{ __typename?: 'Prediction', transactionHash: string, blockNumber: string, timestamp: string, childMarket_id: string, executor_id: string, downDelta: string, upDelta: string, downBalance: string, upBalance: string, downSwapUnderlying: string, downSwapTokens: string, upSwapUnderlying: string, upSwapTokens: string, downAvgPrice?: string | null, upAvgPrice?: string | null, downPriceBefore?: string | null, downPriceAfter?: string | null, upPriceBefore?: string | null, upPriceAfter?: string | null, childMarket?: { __typename?: 'ChildMarket', downToken: string, upToken: string } | null, executor?: { __typename?: 'Executor', owner: string } | null }>, Swap: Array<{ __typename?: 'Swap', transactionHash: string, executor_id?: string | null, childMarket_id: string, logIndex: number, outcomeAmount: string, underlyingAmount: string, pool?: { __typename?: 'Pool', outcomeIndex: number } | null }>, Transfer: Array<{ __typename?: 'Transfer', id: string, transactionHash: string, executor_id: string, token: string, amount: string }>, Position: Array<{ __typename?: 'Position', token: string, balance: string }> };

export type SessionWinnersQueryVariables = Exact<{
  sessionId: Scalars['String']['input'];
  indexes: Array<Scalars['numeric']['input']> | Scalars['numeric']['input'];
}>;


export type SessionWinnersQuery = { __typename?: 'query_root', Session: Array<{ __typename?: 'Session', outcomes: Array<string>, children: Array<{ __typename?: 'ChildMarket', parentOutcomeIndex: string, parentOutcome: string, displayName?: string | null }> }> };

export type SessionGroupsQueryVariables = Exact<{
  where: Session_Bool_Exp;
}>;


export type SessionGroupsQuery = { __typename?: 'query_root', SessionGroup: Array<{ __typename?: 'SessionGroup', id: string, title: string, sessions: Array<{ __typename?: 'Session', id: string, parentMarket: string, deployer: string, marketName: string, title?: string | null, description?: string | null, icon?: string | null, heroImage?: string | null, itemNamePlural?: string | null, outcomeCount: string, keyword: string, openingTime?: string | null }> }> };


export const RealisedPnlDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"RealisedPnl"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"account"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"SessionMove"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"account"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"account"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"token"}},{"kind":"Field","name":{"kind":"Name","value":"amount"}},{"kind":"Field","name":{"kind":"Name","value":"cost"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}}]}},{"kind":"Field","name":{"kind":"Name","value":"Redeem"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"account"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"account"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"account"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"parentOutcomeIndex"}},{"kind":"Field","name":{"kind":"Name","value":"payout"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}}]}}]}}]} as unknown as DocumentNode<RealisedPnlQuery, RealisedPnlQueryVariables>;
export const SessionIndexedDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionIndexed"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"id"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"id"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"IntValue","value":"1"}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"children"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}}]}}]}}]}}]} as unknown as DocumentNode<SessionIndexedQuery, SessionIndexedQueryVariables>;
export const SessionByMetadataDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionByMetadata"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"deployer"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"metadataUri"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"since"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"numeric"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"deployer"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"deployer"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"metadataUri"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"metadataUri"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"openedAt"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_gte"},"value":{"kind":"Variable","name":{"kind":"Name","value":"since"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"openedAt"},"value":{"kind":"EnumValue","value":"desc"}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"IntValue","value":"1"}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"sessionId"}},{"kind":"Field","name":{"kind":"Name","value":"parentMarket"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"children"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"parentOutcomeIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"parentOutcomeIndex"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}}]}}]}},{"kind":"Field","name":{"kind":"Name","value":"chain_metadata"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"latest_processed_block"}},{"kind":"Field","name":{"kind":"Name","value":"block_height"}}]}}]}}]} as unknown as DocumentNode<SessionByMetadataQuery, SessionByMetadataQueryVariables>;
export const GroupTradeKeysDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"GroupTradeKeys"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"entries"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"GroupPrediction_bool_exp"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessions"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"entryOffset"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"externalOffset"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"limit"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"externalLimit"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"GroupPrediction"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"Variable","name":{"kind":"Name","value":"entries"}}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"blockNumber"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"id"},"value":{"kind":"EnumValue","value":"desc"}}]}]}},{"kind":"Argument","name":{"kind":"Name","value":"offset"},"value":{"kind":"Variable","name":{"kind":"Name","value":"entryOffset"}}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"Variable","name":{"kind":"Name","value":"limit"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"timestamp"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"executor"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"owner"}}]}},{"kind":"Field","name":{"kind":"Name","value":"transactionHashes"}}]}},{"kind":"Field","name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessions"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":true}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"distinct_on"},"value":{"kind":"ListValue","values":[{"kind":"EnumValue","value":"blockNumber"},{"kind":"EnumValue","value":"transactionHash"}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"blockNumber"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"EnumValue","value":"desc"}}]}]}},{"kind":"Argument","name":{"kind":"Name","value":"offset"},"value":{"kind":"Variable","name":{"kind":"Name","value":"externalOffset"}}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"Variable","name":{"kind":"Name","value":"externalLimit"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}}]}}]}}]} as unknown as DocumentNode<GroupTradeKeysQuery, GroupTradeKeysQueryVariables>;
export const GroupTradeRowsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"GroupTradeRows"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"entries"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessions"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"predictionTxs"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"externalTxs"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"routers"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Prediction"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"groupPrediction_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"entries"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"blockNumber"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket_id"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"groupPrediction_id"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"timestamp"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"session_id"}},{"kind":"Field","name":{"kind":"Name","value":"downToken"}},{"kind":"Field","name":{"kind":"Name","value":"upToken"}}]}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"executor"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"owner"}}]}},{"kind":"Field","name":{"kind":"Name","value":"downDelta"}},{"kind":"Field","name":{"kind":"Name","value":"upDelta"}},{"kind":"Field","name":{"kind":"Name","value":"downBalance"}},{"kind":"Field","name":{"kind":"Name","value":"upBalance"}},{"kind":"Field","name":{"kind":"Name","value":"downSwapUnderlying"}},{"kind":"Field","name":{"kind":"Name","value":"downSwapTokens"}},{"kind":"Field","name":{"kind":"Name","value":"upSwapUnderlying"}},{"kind":"Field","name":{"kind":"Name","value":"upSwapTokens"}},{"kind":"Field","name":{"kind":"Name","value":"downAvgPrice"}},{"kind":"Field","name":{"kind":"Name","value":"upAvgPrice"}},{"kind":"Field","name":{"kind":"Name","value":"downPriceBefore"}},{"kind":"Field","name":{"kind":"Name","value":"downPriceAfter"}},{"kind":"Field","name":{"kind":"Name","value":"upPriceBefore"}},{"kind":"Field","name":{"kind":"Name","value":"upPriceAfter"}}]}},{"kind":"Field","alias":{"kind":"Name","value":"predictionSwaps"},"name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessions"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"predictionTxs"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":false}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"logIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"logIndex"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeAmount"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingAmount"}},{"kind":"Field","name":{"kind":"Name","value":"pool"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"outcomeIndex"}}]}}]}},{"kind":"Field","alias":{"kind":"Name","value":"externalSwaps"},"name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessions"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"externalTxs"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":true}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"logIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"timestamp"}},{"kind":"Field","name":{"kind":"Name","value":"sender"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeAmount"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingAmount"}},{"kind":"Field","name":{"kind":"Name","value":"pool"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"outcomeIndex"}}]}}]}},{"kind":"Field","name":{"kind":"Name","value":"Transfer"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"predictionTxs"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"counterparty"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"routers"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"token"}},{"kind":"Field","name":{"kind":"Name","value":"amount"}}]}}]}}]} as unknown as DocumentNode<GroupTradeRowsQuery, GroupTradeRowsQueryVariables>;
export const IndexerHeightDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"IndexerHeight"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"chain_metadata"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"latest_processed_block"}},{"kind":"Field","name":{"kind":"Name","value":"block_height"}}]}}]}}]} as unknown as DocumentNode<IndexerHeightQuery, IndexerHeightQueryVariables>;
export const SessionDetailDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionDetail"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"parentMarket"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"parentMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"parentMarket"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"IntValue","value":"1"}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"parentMarket"}},{"kind":"Field","name":{"kind":"Name","value":"deployer"}},{"kind":"Field","name":{"kind":"Name","value":"marketName"}},{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"icon"}},{"kind":"Field","name":{"kind":"Name","value":"heroImage"}},{"kind":"Field","name":{"kind":"Name","value":"itemName"}},{"kind":"Field","name":{"kind":"Name","value":"itemNamePlural"}},{"kind":"Field","name":{"kind":"Name","value":"metadataResolved"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeCount"}},{"kind":"Field","name":{"kind":"Name","value":"deployedChildCount"}},{"kind":"Field","name":{"kind":"Name","value":"invalidToken"}},{"kind":"Field","name":{"kind":"Name","value":"collateralToken"}},{"kind":"Field","name":{"kind":"Name","value":"collateralDecimals"}},{"kind":"Field","name":{"kind":"Name","value":"collateralSymbol"}},{"kind":"Field","name":{"kind":"Name","value":"openedAt"}},{"kind":"Field","name":{"kind":"Name","value":"completedAt"}},{"kind":"Field","name":{"kind":"Name","value":"openingTime"}},{"kind":"Field","name":{"kind":"Name","value":"blocks"}},{"kind":"Field","name":{"kind":"Name","value":"children"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"parentOutcomeIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"parentOutcomeIndex"}},{"kind":"Field","name":{"kind":"Name","value":"parentOutcome"}},{"kind":"Field","name":{"kind":"Name","value":"marketName"}},{"kind":"Field","name":{"kind":"Name","value":"lowerBound"}},{"kind":"Field","name":{"kind":"Name","value":"upperBound"}},{"kind":"Field","name":{"kind":"Name","value":"displayName"}},{"kind":"Field","name":{"kind":"Name","value":"color"}},{"kind":"Field","name":{"kind":"Name","value":"blocks"}},{"kind":"Field","name":{"kind":"Name","value":"upToken"}},{"kind":"Field","name":{"kind":"Name","value":"downToken"}},{"kind":"Field","name":{"kind":"Name","value":"invalidToken"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingToken"}}]}}]}}]}}]} as unknown as DocumentNode<SessionDetailQuery, SessionDetailQueryVariables>;
export const SessionChartDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionChart"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"upOutcome"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Pool"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"outcomeIndex"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"upOutcome"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeIsToken0"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingPerOutcome"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"swaps"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"timestamp"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"logIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"underlyingPerOutcomeAfter"}},{"kind":"Field","name":{"kind":"Name","value":"timestamp"}}]}},{"kind":"Field","alias":{"kind":"Name","value":"firstSwap"},"name":{"kind":"Name","value":"swaps"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"timestamp"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"logIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"IntValue","value":"1"}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"priceBefore"}}]}}]}}]}}]} as unknown as DocumentNode<SessionChartQuery, SessionChartQueryVariables>;
export const SessionGroupMembersDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionGroupMembers"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"id"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"SessionGroup"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"id"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"IntValue","value":"1"}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"sessions"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"groupIndex"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"id"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"parentMarket"}}]}}]}}]}}]} as unknown as DocumentNode<SessionGroupMembersQuery, SessionGroupMembersQueryVariables>;
export const SessionLedgerDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionLedger"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"account"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"SessionMove"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"account"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"account"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"token"}},{"kind":"Field","name":{"kind":"Name","value":"amount"}},{"kind":"Field","name":{"kind":"Name","value":"cost"}}]}}]}}]} as unknown as DocumentNode<SessionLedgerQuery, SessionLedgerQueryVariables>;
export const SessionMetadataDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionMetadata"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"parentMarket"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"parentMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"parentMarket"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"IntValue","value":"1"}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"parentMarket"}},{"kind":"Field","name":{"kind":"Name","value":"deployer"}},{"kind":"Field","name":{"kind":"Name","value":"marketName"}},{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"icon"}},{"kind":"Field","name":{"kind":"Name","value":"heroImage"}},{"kind":"Field","name":{"kind":"Name","value":"openingTime"}}]}}]}}]} as unknown as DocumentNode<SessionMetadataQuery, SessionMetadataQueryVariables>;
export const SessionPathsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionPaths"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"limit"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"openedAt"},"value":{"kind":"EnumValue","value":"desc"}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"Variable","name":{"kind":"Name","value":"limit"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"parentMarket"}}]}}]}}]} as unknown as DocumentNode<SessionPathsQuery, SessionPathsQueryVariables>;
export const SessionStatsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionStats"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Prediction"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"distinct_on"},"value":{"kind":"EnumValue","value":"executor_id"}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"EnumValue","value":"asc"}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"executor"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"owner"}}]}}]}},{"kind":"Field","alias":{"kind":"Name","value":"directSwaps"},"name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"sender"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":false}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"distinct_on"},"value":{"kind":"EnumValue","value":"sender"}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"sender"},"value":{"kind":"EnumValue","value":"asc"}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"sender"}}]}},{"kind":"Field","alias":{"kind":"Name","value":"senderlessSwaps"},"name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"sender"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":true}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":false}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"distinct_on"},"value":{"kind":"EnumValue","value":"executor_id"}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"EnumValue","value":"asc"}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"executor"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"owner"}}]}}]}},{"kind":"Field","name":{"kind":"Name","value":"Pool"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeToken"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingToken"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeIndex"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingPerOutcome"}},{"kind":"Field","name":{"kind":"Name","value":"volumeUnderlying"}},{"kind":"Field","name":{"kind":"Name","value":"volumeOutcome"}}]}}]}}]} as unknown as DocumentNode<SessionStatsQuery, SessionStatsQueryVariables>;
export const SessionTradeKeysDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionTradeKeys"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"predictionOffset"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"externalOffset"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"limit"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Prediction"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"distinct_on"},"value":{"kind":"ListValue","values":[{"kind":"EnumValue","value":"blockNumber"},{"kind":"EnumValue","value":"transactionHash"},{"kind":"EnumValue","value":"executor_id"}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"blockNumber"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"EnumValue","value":"asc"}}]}]}},{"kind":"Argument","name":{"kind":"Name","value":"offset"},"value":{"kind":"Variable","name":{"kind":"Name","value":"predictionOffset"}}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"Variable","name":{"kind":"Name","value":"limit"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}}]}},{"kind":"Field","name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":true}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"distinct_on"},"value":{"kind":"ListValue","values":[{"kind":"EnumValue","value":"blockNumber"},{"kind":"EnumValue","value":"transactionHash"}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"blockNumber"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"EnumValue","value":"desc"}}]}]}},{"kind":"Argument","name":{"kind":"Name","value":"offset"},"value":{"kind":"Variable","name":{"kind":"Name","value":"externalOffset"}}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"Variable","name":{"kind":"Name","value":"limit"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}}]}}]}}]} as unknown as DocumentNode<SessionTradeKeysQuery, SessionTradeKeysQueryVariables>;
export const SessionTradeRowsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionTradeRows"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"predictionTxs"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"externalTxs"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"routers"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Prediction"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"predictionTxs"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket_id"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"timestamp"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"downToken"}},{"kind":"Field","name":{"kind":"Name","value":"upToken"}}]}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"executor"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"owner"}}]}},{"kind":"Field","name":{"kind":"Name","value":"downDelta"}},{"kind":"Field","name":{"kind":"Name","value":"upDelta"}},{"kind":"Field","name":{"kind":"Name","value":"downBalance"}},{"kind":"Field","name":{"kind":"Name","value":"upBalance"}},{"kind":"Field","name":{"kind":"Name","value":"downSwapUnderlying"}},{"kind":"Field","name":{"kind":"Name","value":"downSwapTokens"}},{"kind":"Field","name":{"kind":"Name","value":"upSwapUnderlying"}},{"kind":"Field","name":{"kind":"Name","value":"upSwapTokens"}},{"kind":"Field","name":{"kind":"Name","value":"downAvgPrice"}},{"kind":"Field","name":{"kind":"Name","value":"upAvgPrice"}},{"kind":"Field","name":{"kind":"Name","value":"downPriceBefore"}},{"kind":"Field","name":{"kind":"Name","value":"downPriceAfter"}},{"kind":"Field","name":{"kind":"Name","value":"upPriceBefore"}},{"kind":"Field","name":{"kind":"Name","value":"upPriceAfter"}}]}},{"kind":"Field","alias":{"kind":"Name","value":"predictionSwaps"},"name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"predictionTxs"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":false}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"logIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"logIndex"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeAmount"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingAmount"}},{"kind":"Field","name":{"kind":"Name","value":"pool"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"outcomeIndex"}}]}}]}},{"kind":"Field","alias":{"kind":"Name","value":"externalSwaps"},"name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"externalTxs"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":true}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"logIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"timestamp"}},{"kind":"Field","name":{"kind":"Name","value":"sender"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeAmount"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingAmount"}},{"kind":"Field","name":{"kind":"Name","value":"pool"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"outcomeIndex"}}]}}]}},{"kind":"Field","name":{"kind":"Name","value":"Transfer"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"predictionTxs"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"counterparty"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"routers"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"token"}},{"kind":"Field","name":{"kind":"Name","value":"amount"}}]}}]}}]} as unknown as DocumentNode<SessionTradeRowsQuery, SessionTradeRowsQueryVariables>;
export const SessionsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"Sessions"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"limit"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"offset"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"where"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Session_bool_exp"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"SessionCounter"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"count"}}]}},{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_and"},"value":{"kind":"ListValue","values":[{"kind":"Variable","name":{"kind":"Name","value":"where"}},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"group_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_is_null"},"value":{"kind":"BooleanValue","value":true}}]}}]}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"openedAt"},"value":{"kind":"EnumValue","value":"desc"}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"Variable","name":{"kind":"Name","value":"limit"}}},{"kind":"Argument","name":{"kind":"Name","value":"offset"},"value":{"kind":"Variable","name":{"kind":"Name","value":"offset"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"parentMarket"}},{"kind":"Field","name":{"kind":"Name","value":"deployer"}},{"kind":"Field","name":{"kind":"Name","value":"marketName"}},{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"icon"}},{"kind":"Field","name":{"kind":"Name","value":"heroImage"}},{"kind":"Field","name":{"kind":"Name","value":"itemNamePlural"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeCount"}},{"kind":"Field","name":{"kind":"Name","value":"keyword"}},{"kind":"Field","name":{"kind":"Name","value":"openingTime"}}]}}]}}]} as unknown as DocumentNode<SessionsQuery, SessionsQueryVariables>;
export const LiquidSessionsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"LiquidSessions"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"where"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Session_bool_exp"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"Variable","name":{"kind":"Name","value":"where"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}}]}}]}}]} as unknown as DocumentNode<LiquidSessionsQuery, LiquidSessionsQueryVariables>;
export const WalletTradesDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"WalletTrades"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"executor"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"tokens"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"routers"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Prediction"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"executor"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"blockNumber"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"transactionHash"},"value":{"kind":"EnumValue","value":"desc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket_id"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"blockNumber"}},{"kind":"Field","name":{"kind":"Name","value":"timestamp"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"downToken"}},{"kind":"Field","name":{"kind":"Name","value":"upToken"}}]}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"executor"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"owner"}}]}},{"kind":"Field","name":{"kind":"Name","value":"downDelta"}},{"kind":"Field","name":{"kind":"Name","value":"upDelta"}},{"kind":"Field","name":{"kind":"Name","value":"downBalance"}},{"kind":"Field","name":{"kind":"Name","value":"upBalance"}},{"kind":"Field","name":{"kind":"Name","value":"downSwapUnderlying"}},{"kind":"Field","name":{"kind":"Name","value":"downSwapTokens"}},{"kind":"Field","name":{"kind":"Name","value":"upSwapUnderlying"}},{"kind":"Field","name":{"kind":"Name","value":"upSwapTokens"}},{"kind":"Field","name":{"kind":"Name","value":"downAvgPrice"}},{"kind":"Field","name":{"kind":"Name","value":"upAvgPrice"}},{"kind":"Field","name":{"kind":"Name","value":"downPriceBefore"}},{"kind":"Field","name":{"kind":"Name","value":"downPriceAfter"}},{"kind":"Field","name":{"kind":"Name","value":"upPriceBefore"}},{"kind":"Field","name":{"kind":"Name","value":"upPriceAfter"}}]}},{"kind":"Field","name":{"kind":"Name","value":"Swap"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"childMarket"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"session_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"executor"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"logIndex"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"childMarket_id"}},{"kind":"Field","name":{"kind":"Name","value":"logIndex"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeAmount"}},{"kind":"Field","name":{"kind":"Name","value":"underlyingAmount"}},{"kind":"Field","name":{"kind":"Name","value":"pool"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"outcomeIndex"}}]}}]}},{"kind":"Field","name":{"kind":"Name","value":"Transfer"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"executor"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"token"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"tokens"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"counterparty"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"routers"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"transactionHash"}},{"kind":"Field","name":{"kind":"Name","value":"executor_id"}},{"kind":"Field","name":{"kind":"Name","value":"token"}},{"kind":"Field","name":{"kind":"Name","value":"amount"}}]}},{"kind":"Field","name":{"kind":"Name","value":"Position"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"executor_id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"executor"}}}]}},{"kind":"ObjectField","name":{"kind":"Name","value":"token"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"tokens"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"token"}},{"kind":"Field","name":{"kind":"Name","value":"balance"}}]}}]}}]} as unknown as DocumentNode<WalletTradesQuery, WalletTradesQueryVariables>;
export const SessionWinnersDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionWinners"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"String"}}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"indexes"}},"type":{"kind":"NonNullType","type":{"kind":"ListType","type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"numeric"}}}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"Session"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"id"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_eq"},"value":{"kind":"Variable","name":{"kind":"Name","value":"sessionId"}}}]}}]}},{"kind":"Argument","name":{"kind":"Name","value":"limit"},"value":{"kind":"IntValue","value":"1"}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"outcomes"}},{"kind":"Field","name":{"kind":"Name","value":"children"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"parentOutcomeIndex"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"_in"},"value":{"kind":"Variable","name":{"kind":"Name","value":"indexes"}}}]}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"parentOutcomeIndex"}},{"kind":"Field","name":{"kind":"Name","value":"parentOutcome"}},{"kind":"Field","name":{"kind":"Name","value":"displayName"}}]}}]}}]}}]} as unknown as DocumentNode<SessionWinnersQuery, SessionWinnersQueryVariables>;
export const SessionGroupsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"SessionGroups"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"where"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Session_bool_exp"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"SessionGroup"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"where"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"sessions"},"value":{"kind":"Variable","name":{"kind":"Name","value":"where"}}}]}},{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"id"},"value":{"kind":"EnumValue","value":"asc"}}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"sessions"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"order_by"},"value":{"kind":"ListValue","values":[{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"groupIndex"},"value":{"kind":"EnumValue","value":"asc"}}]},{"kind":"ObjectValue","fields":[{"kind":"ObjectField","name":{"kind":"Name","value":"id"},"value":{"kind":"EnumValue","value":"asc"}}]}]}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"parentMarket"}},{"kind":"Field","name":{"kind":"Name","value":"deployer"}},{"kind":"Field","name":{"kind":"Name","value":"marketName"}},{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"icon"}},{"kind":"Field","name":{"kind":"Name","value":"heroImage"}},{"kind":"Field","name":{"kind":"Name","value":"itemNamePlural"}},{"kind":"Field","name":{"kind":"Name","value":"outcomeCount"}},{"kind":"Field","name":{"kind":"Name","value":"keyword"}},{"kind":"Field","name":{"kind":"Name","value":"openingTime"}}]}}]}}]}}]} as unknown as DocumentNode<SessionGroupsQuery, SessionGroupsQueryVariables>;
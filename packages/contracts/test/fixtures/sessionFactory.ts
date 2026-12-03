import { EXAMPLE_METADATA_URI } from "@foresight/session-metadata";
import { parseEther } from "ethers";

import { type SessionFactory } from "../../typechain-types";

type ParentCategoricalConfig = SessionFactory.ParentCategoricalConfigStruct;
type ChildScalarConfig = SessionFactory.ChildScalarConfigStruct;
type DeploySessionParams = SessionFactory.DeploySessionParamsStruct;

export enum MarketKind {
  Categorical,
  MultiCategorical,
  Scalar,
}

// the shared example document: resolvable on the local mock gateway, so sessions
// deployed with fixture defaults render with real metadata end to end
export const METADATA_URI = EXAMPLE_METADATA_URI;

export function phasedOpenArgs(params: DeploySessionParams): [ParentCategoricalConfig, boolean, string] {
  return [params.parent, params.multiCategoricalParent, params.metadataUri];
}

export function childAt(params: DeploySessionParams, index: number): ChildScalarConfig {
  const child = params.children[index];
  if (!child) {
    throw new Error(`Expected child at index ${index}`);
  }
  return child;
}

export const OUTCOME_LABELS = ["Movie A", "Movie B", "Movie C", "Movie D"];

type SessionOverrides = {
  multiCategoricalParent?: boolean;
  childQuestionPrefix?: string;
  metadataUri?: string;
  openingTime?: number;
  /** Appended to market names, so repeated deploys (e.g. simulate-session runs) stay distinguishable. */
  sessionLabel?: string;
  outcomeLabels?: string[];
  /** Replaces the parent market's name; the session label is still appended. */
  parentMarketName?: string;
};

export function buildTwoOutcomeSession(overrides?: SessionOverrides): DeploySessionParams {
  return buildOutcomeSession(2, overrides);
}

export function buildThreeOutcomeSession(overrides?: SessionOverrides): DeploySessionParams {
  return buildOutcomeSession(3, overrides);
}

export function buildOutcomeSession(outcomeCount: number, overrides?: SessionOverrides): DeploySessionParams {
  const multiCategoricalParent = overrides?.multiCategoricalParent ?? false;
  const childQuestionPrefix = overrides?.childQuestionPrefix ?? "What percentile score will Scooby assign to";
  const openingTime = overrides?.openingTime ?? 1_700_000_000;
  const label = overrides?.sessionLabel ? ` (${overrides.sessionLabel})` : "";

  const outcomes = overrides?.outcomeLabels ?? OUTCOME_LABELS.slice(0, outcomeCount);
  const tokenNames = outcomes.map((outcomeLabel) => outcomeLabel.replace(/\s+/g, "_").toUpperCase());

  return {
    multiCategoricalParent,
    metadataUri: overrides?.metadataUri ?? METADATA_URI,
    parent: {
      marketName: `${overrides?.parentMarketName ?? "Which movies will Scooby watch as part of the “Distilled Scooby's Judgement experiment”?"}${label}`,
      outcomes,
      tokenNames,
      category: "movies",
      lang: "en",
      minBond: parseEther("1"),
      openingTime,
    },
    children: outcomes.map((movieLabel, index) => ({
      parentOutcomeIndex: BigInt(index),
      marketName: `${childQuestionPrefix} ${movieLabel}?${label}[%]`,
      outcomes: ["DOWN", "UP"],
      tokenNames: [`${movieLabel}_DOWN`, `${movieLabel}_UP`],
      lowerBound: 0n,
      // Reality answers scalar questions in 1e18 terms, so bounds are wei-scaled like /create writes them
      upperBound: parseEther("100"),
      minBond: parseEther("1"),
      openingTime: openingTime + 100 + index * 100,
      category: "movies",
      lang: "en",
    })),
  };
}

export type { ChildScalarConfig, DeploySessionParams, ParentCategoricalConfig };

import { indexer, type Session } from "envio";

import { ipfsPath, keywordOf } from "../utils";
import { noteCondition } from "../utils/conditions";
import { fetchChildMarket } from "../utils/contracts/fetchChildMarket";
import { fetchCollateral } from "../utils/contracts/fetchCollateral";
import { fetchOpeningTime } from "../utils/contracts/fetchOpeningTime";
import { fetchParentMarket } from "../utils/contracts/fetchParentMarket";
import { fetchToken } from "../utils/contracts/fetchToken";
import { fetchSessionMetadata } from "../utils/ipfs/fetchSessionMetadata";
import {
  groupClaimOf,
  joinGroup,
  metadataFields,
  RETRY_SWEEP_BLOCKS,
  retryAt,
  retryPendingMetadata,
} from "../utils/sessionGroups";
import { isAvailable, UNAVAILABLE } from "../utils/unavailable";

const SESSION_COUNTER_ID = "global";

// retries fall due on a quiet chain too, with no SessionFactory event to run them
indexer.onBlock(
  { name: "retryPendingMetadata", where: () => ({ block: { number: { _every: RETRY_SWEEP_BLOCKS } } }) },
  async ({ block, context }) => retryPendingMetadata(context, BigInt(block.number)),
);

indexer.onEvent({ contract: "SessionFactory", event: "ParentMarketDeployed" }, async ({ event, context }) => {
  const outcomeCount = Number(event.params.outcomeCount);
  const timestamp = BigInt(event.block.timestamp);
  const block = BigInt(event.block.number);
  await retryPendingMetadata(context, block);

  const [market, metadata, openingTime, collateral] = await Promise.all([
    context.effect(fetchParentMarket, {
      chainId: event.chainId,
      address: event.params.parentMarket,
      outcomeCount,
      deployed: true,
    }),
    context.effect(fetchSessionMetadata, {
      path: ipfsPath(event.params.metadataUri),
      session: event.params.sessionId.toString(),
      attempt: 0,
    }),
    context.effect(fetchOpeningTime, { chainId: event.chainId, address: event.params.parentMarket, deployed: true }),
    context.effect(fetchCollateral, { chainId: event.chainId, factory: event.srcAddress, deployed: true }),
  ]);

  // The parent owns its outcome tokens. Seer hands the same tokens to any parent asking the same
  // question; writing the same row again changes nothing.
  const outcomeTokens = market.outcomeTokens.filter(isAvailable);
  const metas = await Promise.all(
    outcomeTokens.map((address) => context.effect(fetchToken, { chainId: event.chainId, address, deployed: true })),
  );
  outcomeTokens.forEach((address, index) => {
    context.Token.set({
      id: address,
      childMarket_id: undefined,
      outcomeIndex: undefined,
      decimals: metas[index]?.decimals ?? undefined,
      symbol: metas[index]?.symbol ?? undefined,
    });
  });

  const session: Session = {
    id: event.params.sessionId.toString(),
    sessionId: event.params.sessionId,
    deployer: event.params.deployer.toLowerCase(),
    parentMarket: event.params.parentMarket.toLowerCase(),
    outcomeCount: event.params.outcomeCount,
    deployedChildCount: 0n,
    openedAt: timestamp,
    completedAt: 0n,
    marketName: market.marketName,
    outcomes: market.outcomes,
    outcomeTokens: market.outcomeTokens,
    invalidToken: market.invalidToken ?? undefined,
    collateralToken: collateral.token ?? undefined,
    collateralDecimals: collateral.decimals ?? undefined,
    collateralSymbol: collateral.symbol ?? undefined,
    openingTime: openingTime === null ? undefined : BigInt(openingTime),
    chainId: event.chainId,
    factory: event.srcAddress.toLowerCase(),
    metadataUri: event.params.metadataUri,
    ...metadataFields(market, metadata),
    metadataAttempts: 0,
    metadataRetryAt: metadata === null ? retryAt(block, 0) : undefined,
    group_id: undefined,
    groupIndex: undefined,
    groupStatus: metadata === null ? "pending" : undefined,
    transactionHash: event.transaction.hash,
  };
  const claim = groupClaimOf(session, metadata);
  context.Session.set(claim ? await joinGroup(context, session, claim) : session);

  const sessionId = event.params.sessionId.toString();
  [...market.outcomeTokens, market.invalidToken ?? UNAVAILABLE].forEach((token, index) => {
    if (!isAvailable(token)) return;
    context.ParentOutcomeToken.set({
      id: `${sessionId}-${token}`,
      token,
      session_id: sessionId,
      parentOutcomeIndex: BigInt(index),
      invalid: index === outcomeCount,
    });
  });
  await noteCondition(context, event.chainId, event.params.parentMarket);

  // An absolute set from the event, so any replay lands on the same number.
  // Ids start at zero, so the newest counts them all.
  context.SessionCounter.set({
    id: SESSION_COUNTER_ID,
    count: event.params.sessionId + 1n,
  });
});

indexer.onEvent({ contract: "SessionFactory", event: "ChildMarketDeployed" }, async ({ event, context }) => {
  await retryPendingMetadata(context, BigInt(event.block.number));

  const sessionId = event.params.sessionId.toString();
  const session = await context.Session.get(sessionId);

  if (!session) {
    context.log.error(
      `ChildMarketDeployed for unknown session ${sessionId}: skipping child ${event.params.childMarket}`,
    );

    return;
  }

  const outcomeIndex = Number(event.params.parentOutcomeIndex);
  const childMarket = event.params.childMarket.toLowerCase();

  const [metadata, market] = await Promise.all([
    context.effect(fetchSessionMetadata, {
      path: ipfsPath(session.metadataUri),
      session: sessionId,
      attempt: session.metadataAttempts,
    }),
    context.effect(fetchChildMarket, { chainId: event.chainId, address: event.params.childMarket, deployed: true }),
  ]);

  const display = metadata?.children.find((child) => child.outcomeIndex === outcomeIndex) ?? null;

  const sides = (
    [
      [market.down, 0],
      [market.up, 1],
    ] as const
  ).filter(([address]) => isAvailable(address));
  const [owners, metas] = await Promise.all([
    Promise.all(sides.map(([address]) => context.Token.get(address))),
    Promise.all(
      sides.map(([address]) => context.effect(fetchToken, { chainId: event.chainId, address, deployed: true })),
    ),
  ]);
  sides.forEach(([address, side], index) => {
    const owner = owners[index]?.childMarket_id;
    // Seer reuses the tokens of an identical question, so a redeployed child shares them with the
    // original; the original keeps them, and with them the pools and predictions
    if (owner !== undefined && owner !== childMarket) {
      context.log.error(`Token ${address} already belongs to child ${owner}; child ${childMarket} duplicates it`);

      return;
    }
    context.Token.set({
      id: address,
      childMarket_id: childMarket,
      outcomeIndex: side,
      decimals: metas[index]?.decimals ?? undefined,
      symbol: metas[index]?.symbol ?? undefined,
    });
  });

  context.ChildMarket.set({
    id: childMarket,
    session_id: sessionId,
    parentOutcomeIndex: event.params.parentOutcomeIndex,
    parentOutcome: session.outcomes[outcomeIndex] ?? UNAVAILABLE,
    deployedAt: BigInt(event.block.timestamp),
    marketName: market.marketName,
    lowerBound: market.lowerBound,
    upperBound: market.upperBound,
    downToken: market.down,
    upToken: market.up,
    invalidToken: market.invalid,
    underlyingToken: market.underlying,
    displayName: display?.displayName,
    color: display?.color,
    blocks: display?.blocks ?? [],
    keyword: keywordOf([market.marketName, display?.displayName]),
    transactionHash: event.transaction.hash,
  });

  await noteCondition(context, event.chainId, childMarket);

  const deployedChildCount = session.deployedChildCount + 1n;

  context.Session.set({
    ...session,
    deployedChildCount,
    completedAt: deployedChildCount === session.outcomeCount ? BigInt(event.block.timestamp) : session.completedAt,
  });
});

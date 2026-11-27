import type { FlowTx, TxStep } from "@foresight/tx-orchestrator";
import type { Address } from "viem";

import { assertListed, sessionTokensOf } from "./allowed";
import { planPredict, PredictConfigError, tradeWalletShare, type PredictDeps } from "./plan";
import { stepIdsUnder, type StepIds } from "./stepIds";
import type {
  PlannedRequest,
  PredictCtx,
  PredictOption,
  PredictRequest,
  PredictSlippage,
  PredictSnapshot,
} from "./types";

/** A grouped run's shares cannot be used as given: no moved event, a share on an untouched session, or a sum off T. */
export class GroupSharesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GroupSharesError";
  }
}

/** One session of a group, with its own parent market, read on-chain. */
export interface GroupMember {
  sessionId: string;
  ctx: PredictCtx;
  /** The options the visitor moved in this session; empty when none. */
  options: readonly PredictOption[];
  /** Every option of the session, as the chain has its market and tokens. */
  sessionOptions: readonly Omit<PredictOption, "targetPriceWad">[];
}

/** What the whole group run spends, as the popup showed it; T is `collateralIn + creditsToSpend`. */
export type GroupFunding = Pick<
  PredictRequest,
  "deposit" | "depositNative" | "collateralIn" | "collateralBefore" | "creditsFromEoa" | "creditsToSpend"
>;

export interface GroupRequest extends GroupFunding {
  /** One per member, in member order, frozen when the quote is shown. */
  shares: readonly bigint[];
  slippage: PredictSlippage;
  startedAt: number;
}

/** One session's part of a grouped run. */
export interface SubRun {
  sessionId: string;
  ctx: PredictCtx;
  /** The options this sub-run moves, all of its own session. */
  options: readonly PredictOption[];
  /** Every option of this sub-run's session, as the chain has it. */
  sessionOptions: readonly Omit<PredictOption, "targetPriceWad">[];
  /** The tokens this sub-run's approvals may name: its own session's collateral and option tokens. */
  sessionTokens: readonly Address[];
  share: bigint;
  /** This sub-run's funding slice. */
  request: PredictRequest;
}

const sum = (values: readonly bigint[]) => values.reduce((total, each) => total + each, 0n);

/** Throws unless `shares` sum to `total`, none is negative, and only sessions with a moved event hold one. */
function assertShares(total: bigint, moved: readonly number[], shares: readonly bigint[]): void {
  if (!moved.some((count) => count > 0)) throw new GroupSharesError("No session has a moved event.");
  if (shares.length !== moved.length) throw new GroupSharesError("Each session needs one share.");
  if (shares.some((share) => share < 0n)) throw new GroupSharesError("A share cannot be negative.");
  if (shares.some((share, index) => share > 0n && moved[index] === 0)) {
    throw new GroupSharesError("A session with no moved event cannot take a share.");
  }
  if (sum(shares) !== total) throw new GroupSharesError("The shares do not add up to the amount.");
}

/** T over the sessions by how many events each moved: `T / k` each for the k moved, the remainder to one, 0 to the rest. */
export function splitShares(total: bigint, moved: readonly number[]): bigint[] {
  const touched = moved.filter((count) => count > 0).length;
  if (touched === 0) throw new GroupSharesError("No session has a moved event.");
  if (total < 0n) throw new GroupSharesError("The amount cannot be negative.");
  const each = total / BigInt(touched);
  const first = moved.findIndex((count) => count > 0);
  return moved.map((count, index) => (count === 0 ? 0n : index === first ? each + (total % BigInt(touched)) : each));
}

/** Every share but the last as edited, the last derived so they sum to T; a positive share on an untouched session is refused. */
export function adjustShares(total: bigint, moved: readonly number[], edits: readonly bigint[]): bigint[] {
  if (edits.length !== moved.length - 1) throw new GroupSharesError("Each session but the last needs one share.");
  const shares = [...edits, total - sum(edits)];
  assertShares(total, moved, shares);
  return shares;
}

/** One sub-run per member, each with its own context, tokens and funding slice. */
export const planGroup = (members: readonly GroupMember[], request: GroupRequest): SubRun[] =>
  sliceGroup(members, request, []);

/** Each share's credits, filling the shares in order: each takes credits up to its share, the rest of it is cash. */
function fillCredits(shares: readonly bigint[], credits: bigint): bigint[] {
  let left = credits;
  return shares.map((share) => {
    const taken = left < share ? left : share;
    left -= taken;
    return taken;
  });
}

/** Throws unless every market and token of a member belongs to that member alone. */
function assertDistinct(members: readonly GroupMember[]): void {
  const owner = new Map<string, string>();
  for (const member of members) {
    const addresses = [
      member.ctx.parentMarket,
      ...member.sessionOptions.flatMap((each) => [
        each.childMarket,
        each.underlying,
        each.upToken,
        each.downToken,
        each.invalidToken,
      ]),
    ];
    for (const address of addresses) {
      const key = address.toLowerCase();
      if ((owner.get(key) ?? member.sessionId) !== member.sessionId) {
        throw new PredictConfigError("Two sessions of the group name the same market or token.");
      }
      owner.set(key, member.sessionId);
    }
  }
}

/**
 * `planGroup`, with the deposit and the credits transfer carried by the first session not in `skipped`: sessions that
 * ended before signing anything. Every later sub-run draws on what that one deposited. Each sub-run's credits are its
 * share's fill, whether or not an earlier one ran, so a skipped session's credits are spent by no other.
 */
export function sliceGroup(
  members: readonly GroupMember[],
  request: GroupRequest,
  skipped: readonly string[],
): SubRun[] {
  const total = request.collateralIn + request.creditsToSpend;
  assertShares(
    total,
    members.map((member) => member.options.length),
    request.shares,
  );
  if (total === 0n) throw new GroupSharesError("There is no amount to share.");
  // the adapter's mint is known only once the deposit lands, and its hook gives all of it to the session it lands in
  if (request.depositNative) throw new PredictConfigError("A grouped prediction takes its deposit as the collateral.");
  if (request.collateralIn > request.deposit + request.collateralBefore) {
    throw new PredictConfigError("The deposit and the trade wallet hold less than the amount.");
  }
  assertDistinct(members);

  const funded = members.flatMap((member, index) => {
    const share = request.shares[index]!;
    return share > 0n ? [{ member, share }] : [];
  });
  const credits = fillCredits(
    funded.map(({ share }) => share),
    request.creditsToSpend,
  );
  const payer = funded.find(({ member }) => !skipped.includes(member.sessionId))?.member;

  return funded.map(({ member, share }, index) => {
    const spend = credits[index]!;
    const cash = share - spend;
    const pays = member === payer;
    return {
      sessionId: member.sessionId,
      ctx: member.ctx,
      options: member.options,
      sessionOptions: member.sessionOptions,
      sessionTokens: sessionTokensOf(member.ctx, member.sessionOptions),
      share,
      request: {
        options: [...member.options],
        deposit: pays ? request.deposit : 0n,
        depositNative: false,
        collateralIn: cash,
        // a later sub-run draws all of its cash on what the first deposited
        collateralBefore: pays ? request.collateralBefore : cash,
        creditsFromEoa: pays ? request.creditsFromEoa : 0n,
        creditsToSpend: spend,
        slippage: request.slippage,
        startedAt: request.startedAt,
      },
    };
  });
}

/**
 * What the trade wallet must hold before `live[0]`, the sub-run that carries the deposit, signs: the collateral the
 * popup counted on it for every sub-run in `live`, and the credits they spend past the one transfer.
 */
export function tradeWalletDraw(live: readonly SubRun[]): { collateral: bigint; credits: bigint } {
  const payer = live[0];
  if (!payer) return { collateral: 0n, credits: 0n };
  const spend = sum(live.map((sub) => sub.request.creditsToSpend));
  return {
    collateral: tradeWalletShare({
      collateralIn: sum(live.map((sub) => sub.request.collateralIn)),
      collateralBefore: payer.request.collateralBefore,
    }),
    credits: spend > payer.request.creditsFromEoa ? spend - payer.request.creditsFromEoa : 0n,
  };
}

/** A sub-run's step ids, under its session's id. */
export const subRunStepIds = (sub: Pick<SubRun, "sessionId">): StepIds => stepIdsUnder(`${sub.sessionId}/`);

/** A sub-run's steps, with ids no other sub-run of the group shares. */
export const subRunSteps = (
  sub: SubRun,
  request: PlannedRequest,
  deps: PredictDeps,
): TxStep<PredictSnapshot, PredictCtx>[] => planPredict(request, deps, subRunStepIds(sub));

/** Throws `UnlistedTxError` where `tx` departs from the sub-run's own allow-list, as `assertListed` does for one session. */
export const assertSubRunListed = ({ sub, tx, from }: { sub: SubRun; tx: FlowTx; from?: Address }): void =>
  assertListed({ tx, ctx: sub.ctx, sessionTokens: sub.sessionTokens, from, own: sub.sessionOptions });

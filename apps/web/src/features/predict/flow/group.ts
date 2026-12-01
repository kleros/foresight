import type { FlowTx, TxStep } from "@foresight/tx-orchestrator";
import type { Address } from "viem";

import { assertListed, sessionTokensOf, type OptionTokens } from "./allowed";
import { planPredict, tradeWalletShare, type PredictDeps } from "./plan";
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

/** A grouped run's sessions or funding cannot be planned: two members name one address, or the money does not add up. */
export class GroupPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GroupPlanError";
  }
}

/** One session of a group, with its own parent market, read on-chain. */
export interface GroupMember {
  sessionId: string;
  ctx: PredictCtx;
  /** The options the visitor moved in this session; empty when none. */
  options: readonly PredictOption[];
  /** Every option of the session, as the chain has its market and tokens. */
  sessionOptions: readonly OptionTokens[];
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
  /** The tokens this sub-run's approvals may name: its own session's collateral and moved options' tokens. */
  sessionTokens: readonly Address[];
  share: bigint;
  /** This sub-run's funding slice. */
  request: PredictRequest;
}

const OPTION_KEYS = ["childMarket", "underlying", "upToken", "downToken", "invalidToken"] as const;

const CTX_KEYS = ["owner", "executor", "factory", "router", "collateral", "parentMarket", "sDaiAdapter"] as const;

const CREDITS_KEYS = ["token", "manager", "wxdai", "swaprRouter"] as const;

const sum = (values: readonly bigint[]) => values.reduce((total, each) => total + each, 0n);

const sameAddress = (a: Address | null, b: Address | null) =>
  a === null || b === null ? a === b : a.toLowerCase() === b.toLowerCase();

const sameOption = (a: OptionTokens, b: OptionTokens) => OPTION_KEYS.every((key) => sameAddress(a[key], b[key]));

/** The addresses that name `member` and no other session: its parent market and each option's market and tokens. */
const memberAddresses = (member: Pick<GroupMember, "ctx" | "sessionOptions">): Address[] => [
  member.ctx.parentMarket,
  ...member.sessionOptions.flatMap((option) => OPTION_KEYS.map((key) => option[key])),
];

/** True when `a` and `b` name one session the same way: every contract of the context and every option, in order. */
export function sameMember(a: Omit<GroupMember, "options">, b: Omit<GroupMember, "options">): boolean {
  if (a.sessionId !== b.sessionId || a.ctx.chainId !== b.ctx.chainId) return false;
  if (!CTX_KEYS.every((key) => sameAddress(a.ctx[key], b.ctx[key]))) return false;
  const [credits, other] = [a.ctx.credits, b.ctx.credits];
  if (credits === null || other === null) {
    if (credits !== other) return false;
  } else if (!CREDITS_KEYS.every((key) => sameAddress(credits[key], other[key]))) return false;
  return (
    a.sessionOptions.length === b.sessionOptions.length &&
    a.sessionOptions.every((option, index) => sameOption(option, b.sessionOptions[index]!))
  );
}

/** Throws unless each member has its own id and addresses, and moves only options of its own session. */
function assertMembers(members: readonly GroupMember[]): void {
  const owners = new Map<string, string>();
  for (const member of members) {
    if (members.filter((each) => each.sessionId === member.sessionId).length > 1) {
      throw new GroupPlanError(`Session ${member.sessionId} is in the group twice.`);
    }
    for (const address of memberAddresses(member)) {
      const key = address.toLowerCase();
      const owner = owners.get(key);
      if (owner !== undefined && owner !== member.sessionId) {
        throw new GroupPlanError(`Sessions ${owner} and ${member.sessionId} both name ${address}.`);
      }
      owners.set(key, member.sessionId);
    }
    if (!member.options.every((option) => member.sessionOptions.some((each) => sameOption(option, each)))) {
      throw new GroupPlanError(`Session ${member.sessionId} moves an option it does not have.`);
    }
  }
}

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
  const touched = BigInt(moved.filter((count) => count > 0).length);
  if (touched === 0n) throw new GroupSharesError("No session has a moved event.");
  if (total < 0n) throw new GroupSharesError("The amount cannot be negative.");
  const first = moved.findIndex((count) => count > 0);
  return moved.map((count, index) => (count === 0 ? 0n : total / touched + (index === first ? total % touched : 0n)));
}

/** Every share but the last as edited, the last derived so they sum to T; a positive share on an untouched session is refused. */
export function adjustShares(total: bigint, moved: readonly number[], edits: readonly bigint[]): bigint[] {
  if (edits.length !== moved.length - 1) throw new GroupSharesError("Each session but the last needs one share.");
  const shares = [...edits, total - sum(edits)];
  assertShares(total, moved, shares);
  return shares;
}

/** One share's funding: the credits it spends and the cash it splits. */
export interface ShareSlice {
  share: bigint;
  cash: bigint;
  credits: bigint;
}

/** Each share's slice, in order: credits fill the shares in order, each up to its share, and the rest is cash. */
export function shareSlices(shares: readonly bigint[], creditsToSpend: bigint): ShareSlice[] {
  let credits = creditsToSpend;
  return shares.map((share) => {
    const spend = credits < share ? credits : share;
    credits -= spend;
    return { share, cash: share - spend, credits: spend };
  });
}

/** A grouped run's wallet is gone, so its members cannot be read under any account. */
export class GroupWalletError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GroupWalletError";
  }
}

/**
 * One sub-run per member with a share, in member order, each with its own context, tokens and funding slice, as
 * `shareSlices` cuts it. The first sub-run not in `skipped`, those that ended before signing anything, carries the
 * deposit and the one credits transfer.
 */
export function planGroup(
  members: readonly GroupMember[],
  request: GroupRequest,
  skipped: readonly string[] = [],
): SubRun[] {
  const total = request.collateralIn + request.creditsToSpend;
  assertShares(
    total,
    members.map((member) => member.options.length),
    request.shares,
  );
  if (total === 0n) throw new GroupSharesError("There is no amount to share.");
  if ([request.deposit, request.collateralIn, request.collateralBefore, request.creditsFromEoa].some((v) => v < 0n)) {
    throw new GroupPlanError("An amount cannot be negative.");
  }
  // an xDAI deposit's mint is known only once it lands, so no share of it can be fixed beforehand
  if (request.depositNative) throw new GroupPlanError("A grouped prediction takes its deposit as the collateral.");
  if (request.collateralIn > request.deposit + request.collateralBefore) {
    throw new GroupPlanError("The deposit and the trade wallet hold less than the amount.");
  }
  assertMembers(members);

  const slices = shareSlices(request.shares, request.creditsToSpend);
  const funded = members.flatMap((member, index) => {
    const slice = slices[index]!;
    return slice.share > 0n ? [{ member, ...slice }] : [];
  });
  const payer = funded.find(({ member }) => !skipped.includes(member.sessionId))?.member;

  return funded.map(({ member, share, cash, credits: spend }) => {
    const pays = member === payer;
    return {
      sessionId: member.sessionId,
      ctx: member.ctx,
      options: member.options,
      sessionTokens: sessionTokensOf(member.ctx, member.options),
      share,
      request: {
        options: [...member.options],
        deposit: pays ? request.deposit : 0n,
        depositNative: false,
        collateralIn: cash,
        // a later sub-run draws all of its cash on what the payer left in the trade wallet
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
export function walletDraw(live: readonly SubRun[]): { collateral: bigint; credits: bigint } {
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
  assertListed({ tx, ctx: sub.ctx, sessionTokens: sub.sessionTokens, from, own: sub.options });

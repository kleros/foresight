import {
  decodeState,
  describeTxError,
  encodeState,
  type FlowRunStorage,
  type TxGateway,
  type TxReplacementReason,
  type TxStep,
} from "@foresight/tx-orchestrator";
import type { Hash, TransactionReceipt } from "viem";

import type { MetadataUploader } from "@/lib/atlas/types";

import type { DeploySources } from "./orchestratedDriver";
import { IndexerNotReadyError } from "./sessionLookup";
import type { DeployFailure, MarketDeployState } from "./types";
import { walletDeclined } from "./walletDeclined";
import { CHILD_BATCH_SIZE, deployMode } from "../flow/params";
import { batchNumberOf, foldInto, planSessionDeploy, STEP_ID } from "../flow/plan";
import { publishSessionMetadata } from "../flow/publish";
import { readDeployedMarkets } from "../flow/receipts";
import type { DeployedMarkets, SessionDeployCtx, SessionDeploySnapshot, SessionLookup } from "../flow/types";
import { MAX_SESSION_OUTCOMES, type SplitPart } from "../utils/splitDraft";

type UncertainStep = {
  status: "unsure";
  reason: string;
  hash?: Hash;
  replacementReason?: TxReplacementReason;
  prior?: UncertainStep;
};

/** A step without a mark has no unresolved send. */
export type StepMark =
  /** Written before the wallet opens. Still there after the prompt closes, the outcome is unknown. */
  | { status: "sending" }
  /** Sent, or possibly sent, with nothing to show whether it landed. Only the creator releases it. */
  | UncertainStep
  | { status: "submitted"; hash: Hash; replacementReason?: TxReplacementReason; prior?: UncertainStep }
  | { status: "done"; hash?: string };

export type GroupMember = {
  /** Set once the member's document is on IPFS. */
  snapshot?: SessionDeploySnapshot;
  steps: Record<string, StepMark>;
};

/** What storage holds for a group: its partition, frozen at the first start, and each member's steps. */
export type GroupRecord = {
  version: 1;
  ctx: SessionDeployCtx;
  /** Set once any send may have broadcast, and never cleared. */
  sent?: boolean;
  parts: SplitPart[];
  members: GroupMember[];
};

export type GroupMemberProgress = {
  state: MarketDeployState;
  parentMarket?: string;
  question: string;
  outcomes: number;
};

export type GroupHalt = {
  /** `held`: a step may be on chain, and Continue asks before signing it again. `blocked`: only Start over. */
  kind: "stopped" | "held" | "blocked";
  member?: number;
  message: string;
};

export type GroupDeployProgress = {
  stage: "idle" | "running" | "halted" | "complete";
  /** One entry per part, in part order. */
  members: GroupMemberProgress[];
  failure?: DeployFailure;
  halt?: GroupHalt;
  /** Documents are going up; nothing is signed while they do. */
  uploading: boolean;
  /** False until a send of the group may have broadcast. */
  sent: boolean;
  /** Members whose session exists. */
  opened: number;
  /** The indexer's id for the group, once its partition is stored. */
  groupId?: string;
};

export type GroupDeployDriver = {
  /** Starts the group, or resumes the one held in storage. A held member stays held. */
  start(): void;
  /** Signs the stopped member again; for a held one, asks the chain first. */
  retry(): void;
  /** Forgets the group. Sessions already on chain stay there. */
  reset(): void;
  dispose(): void;
  getProgress(): GroupDeployProgress;
  subscribe(listener: () => void): () => void;
};

type Step = TxStep<SessionDeploySnapshot, SessionDeployCtx>;

/** One per group run; `reset` and `dispose` end it, and every late answer checks it first. */
type Life = { alive: boolean };

const STORAGE_PREFIX = "foresight.session-group.";

/** Milliseconds between asks while the indexer reaches the block a Continue was pressed at. */
const INDEX_WAIT_MS = 2_000;
const INDEX_WAIT_ATTEMPTS = 8;

const sameCtx = (a: SessionDeployCtx, b: SessionDeployCtx) =>
  a.chainId === b.chainId &&
  a.factory.toLowerCase() === b.factory.toLowerCase() &&
  a.deployer.toLowerCase() === b.deployer.toLowerCase();

const wrongWallet = (frozen: SessionDeployCtx) =>
  `This group deploys from ${frozen.deployer} on chain ${frozen.chainId}. Switch back to that wallet and network, then try again.`;

const CLOSED_PROMPT = "The page closed while its wallet prompt was open.";

const memberName = (i: number) => `Session ${i + 1}`;

/** As the indexer names a group: the lowercase deployer, a dash, then the key. */
export const indexedGroupId = (deployer: string, key: string) => `${deployer.toLowerCase()}-${key}`;

/** The mempool is not asked: a transaction still pending there is not found. */
const heldHalt = (i: number, reason: string): GroupHalt => ({
  kind: "held",
  member: i,
  message:
    `${memberName(i)} may already be on chain: ${reason} ` +
    "Continue checks the chain first and signs it again only if the session is not found there. " +
    "If your wallet shows its transaction as pending, wait for it to confirm before you continue.",
});

function checkPartition(parts: SplitPart[]): void {
  const key = parts[0]?.group.key;
  if (!key || parts.length < 2) throw new Error("A group needs at least two parts.");
  parts.forEach((part, index) => {
    if (part.group.key !== key || part.group.index !== index || part.group.count !== parts.length) {
      throw new Error("The parts do not form one group. Confirm the split again.");
    }
    if (part.draft.outcomes.length > MAX_SESSION_OUTCOMES) {
      throw new Error(`Part ${index + 1} has more than ${MAX_SESSION_OUTCOMES} outcomes.`);
    }
  });
}

function isRecord(value: unknown): value is GroupRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<GroupRecord>;
  return (
    v.version === 1 &&
    typeof v.ctx?.deployer === "string" &&
    Array.isArray(v.parts) &&
    Array.isArray(v.members) &&
    v.members.length === v.parts.length &&
    v.members.every((m) => typeof m === "object" && m !== null && typeof m.steps === "object")
  );
}

const isOpening = (stepId: string) => stepId === STEP_ID.parent || stepId === STEP_ID.atomic;

/** Whether the snapshot already holds everything a step creates. */
function coveredBySnapshot(snap: SessionDeploySnapshot, stepId: string): boolean {
  if (isOpening(stepId)) return snap.sessionId !== undefined;
  const batch = batchNumberOf(stepId);
  if (batch === null) return false;
  const first = (batch - 1) * CHILD_BATCH_SIZE;
  const last = Math.min(first + CHILD_BATCH_SIZE, snap.deploy.children.length);
  for (let i = first; i < last; i += 1) if (!snap.childMarkets[i]) return false;
  return true;
}

const stepDone = (member: GroupMember, stepId: string) =>
  member.steps[stepId]?.status === "done" || (!!member.snapshot && coveredBySnapshot(member.snapshot, stepId));

function memberDone(member: GroupMember): boolean {
  const snap = member.snapshot;
  if (!snap || snap.sessionId === undefined) return false;
  return snap.deploy.children.every((_, i) => !!snap.childMarkets[i]);
}

export function createGroupDeploy(args: {
  gateway: TxGateway;
  uploader: MetadataUploader;
  ctx: () => SessionDeployCtx;
  /** Holds the frozen partition and each member's steps. */
  storage: FlowRunStorage;
  flowId: string;
  /** Read once, at the first start; the partition is stored before any member deploys. */
  partition: () => SplitPart[];
  /** One member's deploy input, built from its stored part. */
  sources: (part: SplitPart) => DeploySources;
  /** Milliseconds. */
  now?: () => number;
  /** Seconds, off the chain. */
  chainTime?: () => Promise<number>;
  /** Without one, Continue on a held member signs it again without asking the indexer. */
  findSession?: SessionLookup;
  /** The block a Continue waits for the indexer to reach. */
  chainHead?: () => Promise<bigint>;
  sleep?: (ms: number) => Promise<void>;
}): GroupDeployDriver {
  const { gateway, storage } = args;
  const key = `${STORAGE_PREFIX}${args.flowId}`;
  const now = args.now ?? (() => Date.now());
  const chainTime = args.chainTime ?? (() => Promise.resolve(Math.floor(now() / 1000)));
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const listeners = new Set<() => void>();

  let life: Life = { alive: true };
  let disposed = false;
  let record: GroupRecord | null = null;
  let halt: GroupHalt | undefined;
  let busy = false;
  let uploading = false;
  let complete = false;
  /** The member a running loop is on. */
  let active: number | undefined;

  const live = (l: Life) => l === life && l.alive;

  function persist(l: Life): boolean {
    if (!live(l) || !record) return false;
    try {
      storage.setItem(key, encodeState(record));
      return true;
    } catch {
      return false;
    }
  }

  let cached: GroupDeployProgress;
  const notify = () => {
    cached = buildProgress();
    for (const listener of listeners) listener();
  };

  function buildProgress(): GroupDeployProgress {
    const members = (record?.members ?? []).map((member, i): GroupMemberProgress => {
      const part = record?.parts[i];
      const state: MarketDeployState = memberDone(member)
        ? "success"
        : busy && active === i
          ? "running"
          : halt?.member === i
            ? "error"
            : "pending";
      return {
        state,
        parentMarket: member.snapshot?.parentMarket,
        question: part?.draft.name ?? "",
        outcomes: part?.draft.outcomes.length ?? 0,
      };
    });
    const stage: GroupDeployProgress["stage"] = complete
      ? "complete"
      : busy
        ? "running"
        : record || halt
          ? "halted"
          : "idle";
    return {
      stage,
      members,
      halt: busy ? undefined : halt,
      failure: !busy && halt ? { message: halt.message, retryable: halt.kind !== "blocked" } : undefined,
      uploading,
      sent: !!record?.sent || (record?.members ?? []).some((m) => m.snapshot?.sessionId !== undefined),
      opened: (record?.members ?? []).filter((m) => m.snapshot?.sessionId !== undefined).length,
      groupId: record && record.parts[0] ? indexedGroupId(record.ctx.deployer, record.parts[0].group.key) : undefined,
    };
  }

  function stop(l: Life, next: GroupHalt) {
    if (!live(l)) return;
    const member = next.member === undefined ? undefined : record?.members[next.member];
    const uncertain = member && Object.values(member.steps).some((mark) => mark.status === "unsure");
    halt = next.kind === "stopped" && uncertain ? heldHalt(next.member!, next.message) : next;
  }

  function hold(l: Life, i: number, stepId: string, reason: string) {
    const member = record?.members[i];
    if (!live(l) || !member) return;
    const mark = member.steps[stepId];
    record!.sent = true;
    member.steps[stepId] = {
      ...(mark?.status === "unsure" || mark?.status === "submitted" ? mark : {}),
      status: "unsure",
      reason,
    };
    persist(l);
    stop(l, heldHalt(i, reason));
  }

  /** What a stored group says before anything is asked of the chain. */
  function storedHalt(stored: GroupRecord): GroupHalt {
    const i = stored.members.findIndex((m) => !memberDone(m));
    const member = stored.members[i];
    if (member) {
      for (const [stepId, mark] of Object.entries(member.steps)) {
        if (mark.status === "sending") {
          member.steps[stepId] = { status: "unsure", reason: CLOSED_PROMPT };
          stored.sent = true;
        }
      }
      const unsure = Object.values(member.steps).find((mark) => mark.status === "unsure");
      if (unsure?.status === "unsure") return heldHalt(i, unsure.reason);
    }
    return {
      kind: "stopped",
      member: i === -1 ? undefined : i,
      message: "This group's deploy stopped before it finished. Try again picks it up where it stopped.",
    };
  }

  function loadStored() {
    let raw: string | null;
    try {
      raw = storage.getItem(key);
    } catch {
      raw = null;
    }
    if (raw === null) return;
    let parsed: unknown;
    try {
      parsed = decodeState(raw);
    } catch {
      parsed = undefined;
    }
    if (!isRecord(parsed)) {
      halt = {
        kind: "blocked",
        message:
          "A stored group deploy could not be read. Start over to discard it; sessions already on chain stay there.",
      };
      return;
    }
    record = parsed;
    halt = storedHalt(parsed);
  }

  /** The wallet now, checked against the one the group was frozen with. Refusing writes no mark. */
  function walletNow(l: Life, frozen: SessionDeployCtx, i: number): SessionDeployCtx | undefined {
    let current: SessionDeployCtx;
    try {
      current = args.ctx();
    } catch (error) {
      stop(l, { kind: "stopped", member: i, message: describeTxError(error) });
      return undefined;
    }
    if (!sameCtx(current, frozen)) {
      stop(l, { kind: "stopped", member: i, message: wrongWallet(frozen) });
      return undefined;
    }
    return frozen;
  }

  function createRecord(l: Life): boolean {
    let parts: SplitPart[];
    let ctx: SessionDeployCtx;
    try {
      parts = args.partition();
      checkPartition(parts);
      ctx = args.ctx();
    } catch (error) {
      stop(l, { kind: "stopped", message: describeTxError(error) });
      return false;
    }
    record = { version: 1, ctx, parts, members: parts.map(() => ({ steps: {} })) };
    if (!persist(l)) {
      record = null;
      stop(l, { kind: "stopped", message: "This browser could not save the group, so nothing was uploaded or sent." });
      return false;
    }
    return true;
  }

  /** Every member's document goes up before the first signature, while the picked files are still here. */
  async function publishAll(l: Life, group: GroupRecord): Promise<boolean> {
    if (group.members.every((m) => m.snapshot)) return true;
    uploading = true;
    notify();
    try {
      const startedAt = await chainTime();
      if (!live(l)) return false;
      let shared: { hero: string; icon?: string } | undefined = group.members.find((m) => m.snapshot?.images)?.snapshot
        ?.images;
      for (const [i, member] of group.members.entries()) {
        if (member.snapshot) continue;
        const part = group.parts[i]!;
        const sources = args.sources(part);
        const metadata = { ...sources.metadata, group: part.group };
        const published = await publishSessionMetadata({
          uploader: args.uploader,
          images: shared ? { ...sources.images, hero: shared.hero, icon: shared.icon } : sources.images,
          metadata,
          onProgress: () => {},
        });
        if (!live(l)) return false;
        const images = { hero: published.document.session.heroImage, icon: published.document.session.icon };
        shared ??= images;
        member.snapshot = {
          deploy: sources.deploy,
          metadata: { ...metadata, heroImage: "", icon: undefined },
          metadataUri: published.uri,
          images,
          childMarkets: [],
          mode: deployMode(sources.deploy.children.length),
          startedAt,
        };
        persist(l);
        notify();
      }
      return true;
    } catch (error) {
      stop(l, { kind: "stopped", message: `${describeTxError(error)} Nothing was signed.` });
      return false;
    } finally {
      if (live(l)) uploading = false;
    }
  }

  /** Folds a receipt in, or says why the step stopped. */
  function applyReceipt(l: Life, i: number, stepId: string, receipt: TransactionReceipt): boolean {
    const member = record!.members[i]!;
    const mark = member.steps[stepId];
    const sent = mark?.status === "submitted" || mark?.status === "unsure" ? mark : undefined;
    if (sent?.replacementReason && sent.replacementReason !== "repriced") {
      if (sent.prior) member.steps[stepId] = sent.prior;
      else delete member.steps[stepId];
      persist(l);
      stop(l, {
        kind: "stopped",
        member: i,
        message:
          sent.replacementReason === "cancelled"
            ? `${memberName(i)}'s transaction was cancelled in the wallet.`
            : `Another transaction replaced ${memberName(i)}'s transaction.`,
      });
      return false;
    }
    const found = readDeployedMarkets(receipt, record!.ctx.factory);
    const opening = isOpening(stepId);
    const created = opening ? found.sessionId !== undefined : found.childMarkets.length > 0;

    if (receipt.status === "reverted" || !created) {
      // This receipt settles only this attempt, not an earlier unresolved prompt.
      if (sent?.prior) member.steps[stepId] = sent.prior;
      else delete member.steps[stepId];
      if (opening) {
        persist(l);
        stop(l, {
          kind: "stopped",
          member: i,
          message: `${memberName(i)}'s transaction ${receipt.status === "reverted" ? "reverted" : "did not open a session"}.`,
        });
      } else {
        hold(l, i, stepId, "Its branch transaction did not create them, which happens when they exist already.");
      }
      return false;
    }

    fold(member, found);
    member.steps[stepId] = { status: "done", hash: receipt.transactionHash };
    persist(l);
    notify();
    return true;
  }

  function fold(member: GroupMember, found: DeployedMarkets) {
    if (member.snapshot) member.snapshot = foldInto(found)(member.snapshot);
  }

  async function waitReceipt(l: Life, i: number, stepId: string, hash: Hash, earlier: boolean): Promise<boolean> {
    const member = record!.members[i]!;
    try {
      if (earlier) {
        const receipt = await gateway.getReceipt(hash);
        if (!live(l)) return false;
        if (receipt) return applyReceipt(l, i, stepId, receipt);
        const known = await gateway.isKnown(hash);
        if (!live(l)) return false;
        if (!known) {
          hold(l, i, stepId, "The network no longer knows its transaction.");
          return false;
        }
      }
      const receipt = await gateway.waitForReceipt({
        hash,
        onReplaced: (replacement) => {
          if (!live(l)) return;
          const mark = member.steps[stepId];
          if (mark?.status !== "submitted") return;
          member.steps[stepId] = {
            ...mark,
            hash: replacement.hash,
            replacementReason:
              mark.replacementReason && mark.replacementReason !== "repriced"
                ? mark.replacementReason
                : replacement.reason,
          };
          persist(l);
          notify();
        },
      });
      if (!live(l)) return false;
      return applyReceipt(l, i, stepId, receipt);
    } catch (error) {
      stop(l, {
        kind: "stopped",
        member: i,
        message: `${memberName(i)}'s transaction could not be confirmed yet: ${describeTxError(error)} Try again waits for it; nothing new is signed.`,
      });
      return false;
    }
  }

  async function send(l: Life, i: number, step: Step): Promise<boolean> {
    const group = record!;
    const member = group.members[i]!;
    const prior = member.steps[step.id];
    const restore = () => {
      if (prior) member.steps[step.id] = prior;
      else delete member.steps[step.id];
    };
    const ctx = walletNow(l, group.ctx, i);
    if (!ctx) return false;

    member.steps[step.id] = { status: "sending" };
    if (!persist(l)) {
      restore();
      stop(l, {
        kind: "stopped",
        member: i,
        message: "This browser could not save the group's progress, so nothing was sent.",
      });
      return false;
    }
    notify();

    let hash: Hash;
    try {
      const tx = await step.build(ctx, member.snapshot!);
      if (!live(l)) return false;
      try {
        hash = await gateway.sendTransaction(tx);
      } catch (error) {
        if (!live(l)) return false;
        if (walletDeclined(error)) {
          restore();
          persist(l);
          stop(l, { kind: "stopped", member: i, message: `${memberName(i)}: ${describeTxError(error)}` });
        } else {
          hold(
            l,
            i,
            step.id,
            `The wallet answered "${describeTxError(error)}", which does not say whether it sent it.`,
          );
        }
        return false;
      }
    } catch (error) {
      if (!live(l)) return false;
      // A build never reaches the wallet.
      restore();
      persist(l);
      stop(l, { kind: "stopped", member: i, message: `${memberName(i)}: ${describeTxError(error)}` });
      return false;
    }
    if (!live(l)) return false;

    member.steps[step.id] = { status: "submitted", hash, ...(prior?.status === "unsure" ? { prior } : {}) };
    group.sent = true;
    persist(l);
    notify();
    return waitReceipt(l, i, step.id, hash, false);
  }

  /** Asks the indexer for a member's session, as of a block it must have processed first. */
  async function lookUp(l: Life, snap: SessionDeploySnapshot): Promise<DeployedMarkets | null | undefined> {
    const findSession = args.findSession!;
    const through = args.chainHead ? await args.chainHead() : undefined;
    for (let attempt = 1; ; attempt += 1) {
      if (!live(l)) return undefined;
      try {
        return await findSession({
          deployer: record!.ctx.deployer,
          metadataUri: snap.metadataUri!,
          since: snap.startedAt,
          through,
        });
      } catch (error) {
        if (!(error instanceof IndexerNotReadyError) || attempt >= INDEX_WAIT_ATTEMPTS) throw error;
        await sleep(INDEX_WAIT_MS);
      }
    }
  }

  /** Continue on a held step: its own hash first, then the indexer, then a new signature. */
  async function release(l: Life, i: number, stepId: string): Promise<boolean> {
    const member = record!.members[i]!;
    const mark = member.steps[stepId];
    try {
      if (mark?.status === "unsure" && mark.hash) {
        const receipt = await gateway.getReceipt(mark.hash);
        if (!live(l)) return false;
        if (receipt) return applyReceipt(l, i, stepId, receipt);
      }
      if (args.findSession && member.snapshot?.metadataUri) {
        const found = await lookUp(l, member.snapshot);
        if (!live(l) || found === undefined) return false;
        if (found) fold(member, found);
        if (stepDone(member, stepId)) {
          member.steps[stepId] = { status: "done", hash: found?.transactionHash };
          persist(l);
          notify();
          return true;
        }
      }
    } catch (error) {
      if (!live(l)) return false;
      hold(l, i, stepId, `Checking the chain failed: ${describeTxError(error)} Nothing was signed.`);
      return false;
    }
    return true;
  }

  /** `release` is spent on the first held step, so one press signs at most one step again. */
  async function driveMember(l: Life, i: number, mayRelease: { left: boolean }): Promise<boolean> {
    for (;;) {
      if (!live(l)) return false;
      const member = record!.members[i]!;

      // Settled before the plan, whose opening-time check would otherwise strand a session that landed in time.
      const flying = Object.entries(member.steps).find(([id, mark]) => mark.status !== "done" && !stepDone(member, id));
      if (flying) {
        const [stepId, mark] = flying;
        if (mark.status === "submitted") {
          if (!(await waitReceipt(l, i, stepId, mark.hash, true))) return false;
          continue;
        }
        if (!mayRelease.left) {
          hold(l, i, stepId, mark.status === "unsure" ? mark.reason : CLOSED_PROMPT);
          return false;
        }
        mayRelease.left = false;
        if (!(await release(l, i, stepId))) return false;
        if (stepDone(member, stepId)) continue;
      }

      // Planned on every pass, so a retry and a reload both check the opening times against now.
      let plan: Step[];
      try {
        plan = planSessionDeploy(member.snapshot!, { now: now() });
      } catch (error) {
        stop(l, { kind: "stopped", member: i, message: `${memberName(i)}: ${describeTxError(error)}` });
        return false;
      }
      const step = plan.find((candidate) => !stepDone(member, candidate.id));
      if (!step) return true;
      if (!(await send(l, i, step))) return false;
    }
  }

  async function drive(l: Life, releaseHeld: boolean) {
    if (!record && !createRecord(l)) return;
    const group = record!;
    if (!(await publishAll(l, group))) return;

    const mayRelease = { left: releaseHeld };
    for (const i of group.members.keys()) {
      if (memberDone(group.members[i]!)) continue;
      active = i;
      notify();
      if (!(await driveMember(l, i, mayRelease))) return;
    }
    if (!live(l)) return;
    complete = true;
    try {
      storage.removeItem(key);
    } catch {
      // A record left behind resumes as complete: every member reads as done.
    }
  }

  function run(releaseHeld: boolean) {
    if (disposed || busy || complete || halt?.kind === "blocked") return;
    const l = life;
    busy = true;
    halt = undefined;
    notify();
    void drive(l, releaseHeld)
      .catch((error: unknown) => stop(l, { kind: "stopped", message: describeTxError(error) }))
      .finally(() => {
        if (!live(l)) return;
        busy = false;
        active = undefined;
        notify();
      });
  }

  loadStored();
  cached = buildProgress();

  return {
    start: () => run(false),
    retry: () => run(true),

    reset() {
      if (disposed) return;
      life.alive = false;
      life = { alive: true };
      record = null;
      halt = undefined;
      busy = false;
      uploading = false;
      complete = false;
      active = undefined;
      try {
        storage.removeItem(key);
      } catch {
        // A storage that refuses keeps the record, and the next load offers it back.
      }
      notify();
    },

    dispose() {
      disposed = true;
      life.alive = false;
    },

    getProgress: () => cached,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

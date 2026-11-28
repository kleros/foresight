import type { SessionGroupRef } from "@foresight/session-metadata";
import {
  createFlowRunStore,
  decodeState,
  describeTxError,
  encodeState,
  type FlowRunStorage,
  type FlowRunStore,
  type TxGateway,
} from "@foresight/tx-orchestrator";

import type { MetadataUploader } from "@/lib/atlas/types";

import { createGroupClaim } from "./groupClaim";
import { createOrchestratedDeploy, DeployHeldError, type DeploySources } from "./orchestratedDriver";
import type { DeployFailure, MarketDeployState, SessionDeployDriver } from "./types";
import { publishSessionMetadata, type UnpublishedMetadata } from "../flow/publish";
import type { SessionDeployCtx, SessionDeployInput, SessionLookup } from "../flow/types";
import type { SplitPart } from "../utils/splitDraft";

export type GroupDeployProgress = {
  stage: "idle" | "running" | "halted" | "complete";
  /** One entry per part, in part order. */
  members: Array<{ state: MarketDeployState; parentMarket?: string; question: string; outcomes: number }>;
  failure?: DeployFailure;
  /** True while the group's documents upload, before anything is signed. */
  uploading?: boolean;
};

export type GroupDeployDriver = {
  /** Starts the group, or resumes the one held in storage. */
  start(): void;
  /** Signs the stopped member again. */
  retry(): void;
  /** Forgets the group. Sessions already on chain stay there. */
  reset(): void;
  dispose(): void;
  getProgress(): GroupDeployProgress;
  subscribe(listener: () => void): () => void;
};

/** Why a member waits on the creator: its prompt was open, or its hash was dropped. */
type HoldKind = "unknown" | "dropped";

/** One member, with everything its deploy needs already on IPFS. */
type FrozenMember = {
  group: SessionGroupRef;
  question: string;
  deploy: SessionDeployInput;
  metadata: UnpublishedMetadata;
  metadataUri: string;
  images: { hero: string; icon?: string };
  /** Set before the member's first run, so a lost run is not mistaken for one never started. */
  attempted?: true;
  /** Set while the member waits on the creator, since resuming can clear the run's own trace of it. */
  held?: HoldKind;
  done?: { parentMarket?: string };
};

type GroupRecord = {
  version: 1;
  key: string;
  ctx: SessionDeployCtx;
  /** Seconds, off the chain. Every member's session lookup counts from here. */
  startedAt: number;
  members: FrozenMember[];
};

const ELSEWHERE = "This group is being deployed in another tab. This page follows it, and can take over once it stops.";
const GONE = "This group was finished or reset in another tab.";
const REPLACED = "Another tab started a new group since. This page shows that one now.";
const POLL_MS = 1_500;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function isMember(value: unknown): value is FrozenMember {
  return (
    isRecord(value) &&
    typeof value.question === "string" &&
    typeof value.metadataUri === "string" &&
    isRecord(value.deploy) &&
    isRecord(value.metadata) &&
    isRecord(value.images) &&
    isRecord(value.group)
  );
}

function isGroupRecord(value: unknown): value is GroupRecord {
  if (!isRecord(value) || value.version !== 1 || typeof value.key !== "string") return false;
  if (typeof value.startedAt !== "number" || !Array.isArray(value.members) || value.members.length === 0) return false;
  const ctx = value.ctx;
  return (
    isRecord(ctx) &&
    typeof ctx.chainId === "number" &&
    typeof ctx.factory === "string" &&
    typeof ctx.deployer === "string" &&
    value.members.every(isMember)
  );
}

const sameCtx = (a: SessionDeployCtx, b: SessionDeployCtx) =>
  a.chainId === b.chainId &&
  a.deployer.toLowerCase() === b.deployer.toLowerCase() &&
  a.factory.toLowerCase() === b.factory.toLowerCase();

function checkPartition(parts: SplitPart[]): void {
  const key = parts[0]?.group.key;
  if (!key || parts.length < 2) throw new Error("A group needs at least two parts.");
  parts.forEach((part, index) => {
    if (part.group.key !== key || part.group.index !== index || part.group.count !== parts.length) {
      throw new Error(`Part ${index + 1} does not hold its place in the group.`);
    }
  });
}

function memberState(driver: SessionDeployDriver): MarketDeployState {
  switch (driver.getProgress().stage) {
    case "complete":
    case "indexing":
      return "success";
    case "halted":
      return "error";
    case "idle":
      return "pending";
    default:
      return "running";
  }
}

/** Uploads a file once however many members carry it. */
function sharedUploads(uploader: MetadataUploader): MetadataUploader {
  const files = new Map<File, Promise<string>>();
  return {
    ...uploader,
    uploadFile(file) {
      let uri = files.get(file);
      if (!uri) {
        uri = uploader.uploadFile(file);
        files.set(file, uri);
      }
      return uri;
    },
  };
}

export const createGroupDeploy = (args: {
  gateway: TxGateway;
  uploader: MetadataUploader;
  /** The wallet as it is now. A group deploys only from the one it was split under. */
  ctx: () => SessionDeployCtx;
  /** Holds the frozen partition, each member's run, and which driver may sign. */
  storage: FlowRunStorage;
  flowId: string;
  /** Read once, at the first start; the partition is stored before any member deploys. */
  partition: () => SplitPart[];
  /** One member's deploy input, built from its part. Read only before the partition is stored. */
  sources: (part: SplitPart) => DeploySources;
  /** Without one, a member whose run was lost is held for the creator rather than opened again. */
  findSession?: SessionLookup;
  /** Milliseconds. */
  now?: () => number;
  /** Seconds, off the chain. */
  chainTime?: () => Promise<number>;
}): GroupDeployDriver => {
  const now = args.now ?? (() => Date.now());
  const chainTime = args.chainTime ?? (() => Promise.resolve(Math.floor(now() / 1000)));
  const recordKey = `foresight.session-create-group.${args.flowId}`;
  // A member's run never expires: the group record that points at it does not.
  const runs = createFlowRunStore({ storage: args.storage, now, unsettled: () => true });
  const memberFlowId = (key: string, index: number) => `${args.flowId}.${key}.${index}`;
  const claim = createGroupClaim({ storage: args.storage, key: `${recordKey}.claim`, now, onLost: () => lost() });
  const listeners = new Set<() => void>();

  function read(): GroupRecord | null {
    try {
      const raw = args.storage.getItem(recordKey);
      if (raw === null) return null;
      const parsed = decodeState<unknown>(raw);
      return isGroupRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  const write = (record: GroupRecord) => args.storage.setItem(recordKey, encodeState(record));

  /** What is on screen. Never acted on: every action reads storage again. */
  let view = read();
  let failure: DeployFailure | undefined;
  let uploading = false;
  let member: {
    key: string;
    index: number;
    driver: SessionDeployDriver;
    unsubscribe: () => void;
    decided: boolean;
  } | null = null;
  /** A resume the creator chose to continue, by member and step. */
  let confirmed: { key: string; index: number; stepId: string } | null = null;
  /** A member whose run was lost, that the creator chose to start again. */
  let restartLost: { key: string; index: number } | null = null;
  /** The member a group-level stop let go of, still shown as stopped. */
  let stopped: { key: string; index: number } | null = null;
  let disposed = false;
  /** Bumped by every stop, so an older action's continuation does nothing. */
  let epoch = 0;
  /** Wallet prompts not yet answered. The claim is held until they are. */
  let sending = 0;
  let poll: ReturnType<typeof setInterval> | null = null;

  function buildProgress(): GroupDeployProgress {
    const at = (place: { key: string; index: number } | null, index: number) =>
      !!place && place.key === view?.key && place.index === index;
    const members = (view?.members ?? []).map((m, index) => ({
      state: m.done
        ? ("success" as const)
        : member && at(member, index)
          ? memberState(member.driver)
          : at(stopped, index)
            ? ("error" as const)
            : ("pending" as const),
      parentMarket: m.done?.parentMarket,
      question: m.question,
      outcomes: m.deploy.parent.outcomes.length,
    }));
    const shown = failure ?? member?.driver.getProgress().failure;
    const complete = !!view && view.members.every((m) => m.done);

    let stage: GroupDeployProgress["stage"] = "idle";
    if (complete) stage = "complete";
    else if (shown || (member && memberState(member.driver) === "error")) stage = "halted";
    else if (uploading || member) stage = "running";

    return { stage, members, failure: complete ? undefined : shown, ...(uploading ? { uploading } : {}) };
  }

  let cached = buildProgress();
  const notify = () => {
    cached = buildProgress();
    for (const listener of listeners) listener();
  };

  function stopPolling() {
    if (poll !== null) clearInterval(poll);
    poll = null;
  }

  /** Follows another tab's progress until this one acts again. */
  function follow() {
    if (poll !== null || disposed) return;
    poll = setInterval(() => {
      view = read();
      if (!view) failure = { message: GONE, retryable: false };
      if (!view || view.members.every((m) => m.done)) stopPolling();
      notify();
    }, POLL_MS);
  }

  function letGo() {
    if (sending === 0) claim.release();
  }

  function dropMember() {
    if (!member) return;
    member.unsubscribe();
    member.driver.dispose();
    member = null;
  }

  function halt(message: string, retryable: boolean) {
    epoch += 1;
    if (member) stopped = { key: member.key, index: member.index };
    failure = { message, retryable };
    uploading = false;
    if (sending === 0) dropMember();
    letGo();
    notify();
  }

  function lost() {
    if (disposed) return;
    halt("Another tab took over this group.", true);
    follow();
  }

  /** Why a member may not prompt now, or null when it may. */
  function refusal(key: string, index: number, frozen: SessionDeployCtx, driver: () => SessionDeployDriver | null) {
    if (disposed) return "This deploy was closed.";
    if (!member || member.driver !== driver()) return "This member was stopped.";
    if (!claim.held()) return ELSEWHERE;
    const stored = read();
    if (!stored || stored.key !== key) return GONE;
    if (stored.members[index]?.done) return `Session ${index + 1} was deployed in another tab.`;
    let live: SessionDeployCtx;
    try {
      live = args.ctx();
    } catch (error) {
      return describeTxError(error);
    }
    return sameCtx(live, frozen) ? null : wrongWallet(frozen);
  }

  const wrongWallet = (frozen: SessionDeployCtx) =>
    `This group deploys from ${frozen.deployer} on chain ${frozen.chainId}. Switch back to that wallet and network to continue it.`;

  /** Refuses every prompt `refusal` forbids, and keeps the claim held while one is open. */
  function gated(key: string, index: number, frozen: SessionDeployCtx, driver: () => SessionDeployDriver | null) {
    const gateway: TxGateway = {
      getReceipt: (hash) => args.gateway.getReceipt(hash),
      isKnown: (hash) => args.gateway.isKnown(hash),
      waitForReceipt: (opts) => args.gateway.waitForReceipt(opts),
      async sendTransaction(tx, opts) {
        const why = refusal(key, index, frozen, driver);
        if (why) throw new DeployHeldError(why);
        sending += 1;
        try {
          return await args.gateway.sendTransaction(tx, opts);
        } finally {
          sending -= 1;
          if (sending === 0 && (disposed || failure)) {
            const token = epoch;
            // A turn later, so the run has recorded the answer before it is let go of.
            setTimeout(() => {
              if (sending > 0 || token !== epoch) return;
              dropMember();
              claim.release();
            }, 0);
          }
        }
      },
    };
    return gateway;
  }

  /** A member's run store that writes only for the claimant, and forgets a run only once it is recorded done. */
  function guarded(key: string, index: number): FlowRunStore {
    return {
      ...runs,
      save(run) {
        if (!claim.held()) throw new DeployHeldError(ELSEWHERE);
        runs.save(run);
      },
      clear(flowId) {
        const stored = read();
        if (stored?.key === key && stored.members[index]?.done) runs.clear(flowId);
      },
    };
  }

  function recordDone(key: string, index: number, driver: SessionDeployDriver) {
    const stored = read();
    if (!stored || stored.key !== key) {
      view = stored;
      halt(GONE, false);
      return;
    }
    const frozen = stored.members[index];
    if (!frozen) return;
    if (!frozen.done) {
      const next: GroupRecord = {
        ...stored,
        members: stored.members.map((m, i) =>
          i === index ? { ...m, done: { parentMarket: driver.getProgress().parentMarket } } : m,
        ),
      };
      try {
        write(next);
      } catch (error) {
        halt(
          `Session ${index + 1} is on chain, but this browser could not record it (${describeTxError(error)}). ` +
            "Free some browser storage, then try again.",
          true,
        );
        return;
      }
      view = next;
    } else {
      view = stored;
    }
    runs.clear(memberFlowId(key, index));
    const token = epoch;
    queueMicrotask(() => {
      if (member?.driver === driver) dropMember();
      if (token === epoch && !disposed) runNext();
    });
    notify();
  }

  function heldMessage(index: number, kind: HoldKind): string {
    const check = args.findSession
      ? "Continuing asks the indexer first, and skips the session if it finds it."
      : "Continuing could pay for it twice.";
    if (kind === "unknown") {
      return (
        `Session ${index + 1}'s wallet prompt was open when its page closed, so it may already be on chain. ` +
        `Reject that prompt in your wallet if it is still open. ${check}`
      );
    }
    return `Session ${index + 1}'s transaction was dropped by the node, so it may yet land. ${check}`;
  }

  function onMember(key: string, index: number, driver: SessionDeployDriver) {
    if (!member || member.driver !== driver) return;
    const progress = driver.getProgress();

    if (progress.stage === "complete" || progress.stage === "indexing") {
      recordDone(key, index, driver);
      return;
    }

    const { resume } = progress;
    if (resume && !member.decided) {
      member.decided = true;
      const chosen = confirmed?.key === key && confirmed.index === index && confirmed.stepId === resume.stepId;
      if (resume.blocked) {
        halt(resume.blocked, false);
        return;
      }
      const stored = read();
      const mark = stored?.key === key ? stored.members[index]?.held : undefined;
      const kind: HoldKind | undefined =
        resume.outcome === "unknown" || resume.outcome === "dropped"
          ? resume.outcome
          : resume.outcome === "none"
            ? mark
            : undefined;
      if (!kind || chosen) {
        confirmed = null;
        if (mark) markHeld(key, index, undefined);
        queueMicrotask(() => {
          if (member?.driver === driver && !disposed) driver.continueRecovered();
        });
      } else {
        confirmed = { key, index, stepId: resume.stepId };
        if (mark !== kind) markHeld(key, index, kind);
        halt(heldMessage(index, kind), true);
        return;
      }
    }

    if (progress.stage === "halted" && progress.failure) letGo();
    notify();
  }

  /** Best effort: a hold that fails to store is still shown on this page. */
  function markHeld(key: string, index: number, kind: HoldKind | undefined) {
    const stored = read();
    if (!stored || stored.key !== key) return;
    try {
      write({ ...stored, members: stored.members.map((m, i) => (i === index ? { ...m, held: kind } : m)) });
    } catch {
      // a mark left behind asks the creator once more; one never stored is still shown here
    }
  }

  function runNext() {
    const stored = read();
    if (!stored || stored.key !== view?.key) {
      view = stored;
      halt(stored ? REPLACED : GONE, !!stored);
      return;
    }
    view = stored;

    const index = stored.members.findIndex((m) => !m.done);
    const frozen = stored.members[index];
    if (!frozen) {
      claim.release();
      notify();
      return;
    }

    const flowId = memberFlowId(stored.key, index);
    if (!runs.load(flowId) && frozen.attempted) {
      const chosen = restartLost?.key === stored.key && restartLost.index === index;
      if (!args.findSession && !chosen) {
        restartLost = { key: stored.key, index };
        halt(
          `Session ${index + 1} was started before, and this browser no longer has its record, so it may already ` +
            "be on chain. Check your wallet's activity: continue only if no transaction opened it.",
          true,
        );
        return;
      }
    }
    restartLost = null;

    if (!frozen.attempted) {
      const next: GroupRecord = {
        ...stored,
        members: stored.members.map((m, i) => (i === index ? { ...m, attempted: true as const } : m)),
      };
      try {
        write(next);
      } catch (error) {
        halt(`This browser could not store the group's progress (${describeTxError(error)}).`, true);
        return;
      }
      view = next;
    }

    let driver: SessionDeployDriver | null = null;
    driver = createOrchestratedDeploy({
      gateway: gated(stored.key, index, stored.ctx, () => driver),
      uploader: args.uploader,
      ctx: () => stored.ctx,
      flowId,
      outcomeCount: frozen.deploy.children.length,
      sources: () => ({
        deploy: frozen.deploy,
        metadata: frozen.metadata,
        metadataUri: frozen.metadataUri,
        images: frozen.images,
        startedAt: stored.startedAt,
      }),
      store: guarded(stored.key, index),
      findSession: args.findSession,
      now,
      chainTime,
    });
    const own = driver;
    member = {
      key: stored.key,
      index,
      driver: own,
      unsubscribe: own.subscribe(() => onMember(stored.key, index, own)),
      decided: false,
    };
    notify();
    own.start();
  }

  /** Uploads every member's document, then stores the partition. Nothing is signed before both. */
  async function freeze(token: number) {
    uploading = true;
    notify();

    let record: GroupRecord;
    try {
      const parts = args.partition();
      checkPartition(parts);
      const ctx = args.ctx();
      const startedAt = await chainTime();
      const uploader = sharedUploads(args.uploader);
      const members: FrozenMember[] = [];
      for (const part of parts) {
        if (token !== epoch || disposed) return;
        const sources = args.sources(part);
        const metadata = { ...sources.metadata, group: part.group };
        const published = await publishSessionMetadata({ uploader, images: sources.images, metadata });
        members.push({
          group: part.group,
          question: sources.deploy.parent.marketName,
          deploy: sources.deploy,
          metadata,
          metadataUri: published.uri,
          images: { hero: published.document.session.heroImage, icon: published.document.session.icon },
        });
      }
      if (token !== epoch || disposed) return;
      if (!claim.held()) throw new DeployHeldError(ELSEWHERE);
      if (read()) throw new DeployHeldError("Another tab stored a group while this one uploaded.");
      record = { version: 1, key: parts[0]!.group.key, ctx, startedAt, members };
      write(record);
    } catch (error) {
      if (token !== epoch || disposed) return;
      halt(describeTxError(error), true);
      return;
    }

    uploading = false;
    view = record;
    runNext();
  }

  function begin() {
    if (uploading || sending > 0) return;
    disposed = false;
    if (member && !failure && member.driver.getProgress().stage !== "halted") return;
    epoch += 1;
    const token = epoch;
    failure = undefined;
    stopped = null;
    dropMember();

    if (!claim.take()) {
      view = read() ?? view;
      failure = { message: ELSEWHERE, retryable: true };
      follow();
      notify();
      return;
    }
    stopPolling();

    const stored = read();
    if (!stored) {
      if (view) {
        view = null;
        halt(GONE, false);
        return;
      }
      void freeze(token);
      return;
    }
    if (view && view.key !== stored.key) {
      view = stored;
      halt(REPLACED, true);
      return;
    }
    view = stored;

    let live: SessionDeployCtx;
    try {
      live = args.ctx();
    } catch (error) {
      halt(describeTxError(error), true);
      return;
    }
    if (!sameCtx(live, stored.ctx)) {
      halt(wrongWallet(stored.ctx), true);
      return;
    }
    runNext();
  }

  return {
    start: begin,
    retry: begin,

    reset() {
      if (sending > 0) return;
      disposed = false;
      if (!claim.take()) {
        failure = { message: `${ELSEWHERE} Stop it there before starting over.`, retryable: true };
        follow();
        notify();
        return;
      }
      epoch += 1;
      uploading = false;
      stopPolling();
      dropMember();
      const stored = read();
      if (stored && (!view || stored.key !== view.key)) {
        view = stored;
        halt(REPLACED, true);
        return;
      }
      if (stored) {
        stored.members.forEach((_, index) => runs.clear(memberFlowId(stored.key, index)));
        args.storage.removeItem(recordKey);
      }
      view = null;
      failure = undefined;
      stopped = null;
      confirmed = null;
      restartLost = null;
      claim.release();
      notify();
    },

    dispose() {
      disposed = true;
      epoch += 1;
      uploading = false;
      stopPolling();
      if (sending === 0) {
        dropMember();
        claim.release();
      }
    },

    getProgress: () => cached,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};

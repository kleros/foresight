import {
  createFlowRunStore,
  describeTxError,
  type FlowRunStorage,
  type FlowRunStore,
  type TxGateway,
} from "@foresight/tx-orchestrator";

import type { MetadataUploader } from "@/lib/atlas/types";

import { createOrchestratedDeploy, type DeploySources } from "./orchestratedDriver";
import type { DeployFailure, MarketDeployState, SessionDeployDriver, SessionDeployProgress } from "./types";
import type { SessionDeployCtx, SessionLookup } from "../flow/types";
import type { SplitPart } from "../utils/splitDraft";

export type GroupDeployProgress = {
  stage: "idle" | "running" | "halted" | "complete";
  /** One entry per part, in part order. */
  members: Array<{ state: MarketDeployState; question: string; parentMarket?: string }>;
  failure?: DeployFailure;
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

/** Uris of the images every member shares, once the first member has published them. */
export type GroupImages = { hero: string; icon?: string };

/** The frozen partition, who deploys it, and what each member left on chain once it completed. */
type GroupRecord = {
  parts: SplitPart[];
  ctx: SessionDeployCtx;
  done: Array<{ parentMarket?: string } | null>;
  images?: GroupImages;
};

const recordKey = (flowId: string) => `foresight.session-create-group.${flowId}`;

function readRecord(storage: FlowRunStorage, flowId: string): GroupRecord | null {
  const raw = storage.getItem(recordKey(flowId));
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GroupRecord>;
    if (!Array.isArray(parsed.parts) || !Array.isArray(parsed.done)) return null;
    if (parsed.parts.length !== parsed.done.length) return null;
    const { ctx } = parsed;
    if (typeof ctx?.deployer !== "string" || typeof ctx.factory !== "string" || typeof ctx.chainId !== "number") {
      return null;
    }
    return parsed as GroupRecord;
  } catch {
    return null;
  }
}

const sameGroup = (a: GroupRecord, b: GroupRecord) => a.parts[0]?.group.key === b.parts[0]?.group.key;

const sameCtx = (a: SessionDeployCtx, b: SessionDeployCtx) =>
  a.chainId === b.chainId &&
  a.deployer.toLowerCase() === b.deployer.toLowerCase() &&
  a.factory.toLowerCase() === b.factory.toLowerCase();

const publishedImages = (progress: SessionDeployProgress): GroupImages | undefined =>
  progress.images?.hero ? { hero: progress.images.hero, icon: progress.images.icon } : undefined;

function memberState(progress: SessionDeployProgress): MarketDeployState {
  if (progress.stage === "complete") return "success";
  if (progress.stage === "halted") return "error";
  if (progress.stage === "idle") return "pending";
  return "running";
}

export const createGroupDeploy = (args: {
  gateway: TxGateway;
  uploader: MetadataUploader;
  /** The wallet as it is now. The group deploys only from the one it was split under. */
  ctx: () => SessionDeployCtx;
  /** Holds the frozen partition and each member's run. */
  storage: FlowRunStorage;
  flowId: string;
  /** Read once, at the first start; the partition is stored before any member deploys. */
  partition: () => SplitPart[];
  /** One member's deploy input, built from its stored part and the images earlier members published. */
  sources: (part: SplitPart, images: GroupImages | undefined) => DeploySources;
  /** Without one, a member whose wallet prompt was open when the tab closed is held for the creator. */
  findSession?: SessionLookup;
  /** Milliseconds. */
  now?: () => number;
  /** Seconds, off the chain. */
  chainTime?: () => Promise<number>;
}): GroupDeployDriver => {
  // A member's run outlives the default expiry: the group record that points at it does not expire.
  const memberStore = createFlowRunStore({ storage: args.storage, now: args.now, unsettled: () => true });
  const memberFlowId = (part: SplitPart) => `${args.flowId}/${part.group.key}/${part.group.index}`;
  const listeners = new Set<() => void>();

  let record = readRecord(args.storage, args.flowId);
  let current: { index: number; driver: SessionDeployDriver; unsubscribe: () => void } | null = null;
  /** A stop of the group's own, outside any member's run. */
  let failure: DeployFailure | undefined;
  /** A recovered member that may already be on chain, held until the creator continues it. */
  let heldResume = false;

  /** Another tab may have moved the group on since this one last looked. */
  const reread = () => {
    record = readRecord(args.storage, args.flowId);
    return record;
  };

  /** Stored before it is held, so a partition that failed to store is never deployed. */
  const write = (next: GroupRecord) => {
    args.storage.setItem(recordKey(args.flowId), JSON.stringify(next));
    record = next;
  };

  /** Throws unless the wallet is the one the group was split under. */
  function frozenCtx(frozen: GroupRecord): SessionDeployCtx {
    const live = args.ctx();
    if (!sameCtx(live, frozen.ctx)) {
      throw new Error(
        `This group is deployed from ${frozen.ctx.deployer} on chain ${frozen.ctx.chainId}. ` +
          "Switch back to that wallet and network to continue it.",
      );
    }
    return frozen.ctx;
  }

  /**
   * A member's run is kept until its completion is in the group record, so a
   * failed record write is recovered from the run instead of deployed again.
   */
  function memberRunStore(index: number): FlowRunStore {
    return {
      ...memberStore,
      clear(flowId) {
        if (readRecord(args.storage, args.flowId)?.done[index]) memberStore.clear(flowId);
      },
    };
  }

  function buildProgress(): GroupDeployProgress {
    const members = (record?.parts ?? []).map((part, index) => {
      const done = record?.done[index];
      const question = part.draft.name;
      if (done) return { state: "success" as const, question, parentMarket: done.parentMarket };
      if (current?.index === index) return { state: memberState(current.driver.getProgress()), question };
      return { state: "pending" as const, question };
    });
    const shown = failure ?? current?.driver.getProgress().failure;

    let stage: GroupDeployProgress["stage"] = "idle";
    if (record && record.done.every(Boolean)) stage = "complete";
    else if (shown || current?.driver.getProgress().stage === "halted") stage = "halted";
    else if (current) stage = "running";

    return { stage, members, failure: shown };
  }

  let cached = buildProgress();
  const notify = () => {
    cached = buildProgress();
    for (const listener of listeners) listener();
  };

  function release() {
    current?.unsubscribe();
    current?.driver.dispose();
    current = null;
  }

  function halt(message: string, retryable: boolean) {
    release();
    failure = { message, retryable };
    notify();
  }

  /** @returns whether the completion is stored. */
  function recordDone(index: number, progress: SessionDeployProgress): boolean {
    const held = record;
    // Not adopted on a mismatch: this tab keeps showing, and resetting, its own group.
    const fresh = readRecord(args.storage, args.flowId);
    if (!fresh || !held || !sameGroup(fresh, held)) {
      halt("This group was reset in another tab.", false);
      return false;
    }
    if (fresh.done[index]) {
      record = fresh;
      return true;
    }
    try {
      write({
        ...fresh,
        done: fresh.done.map((d, i) => (i === index ? { parentMarket: progress.parentMarket } : d)),
        images: fresh.images ?? publishedImages(progress),
      });
      return true;
    } catch (error) {
      halt(
        `Session ${index + 1} is on chain, but this browser could not record it: ${describeTxError(error)} ` +
          "Free some browser storage and try again.",
        true,
      );
      return false;
    }
  }

  function onMember(index: number) {
    if (!record || !current || current.index !== index) return;
    const progress = current.driver.getProgress();

    if (progress.stage === "complete") {
      if (!recordDone(index, progress)) return;
      release();
      runNext();
      return;
    }

    const { resume } = progress;
    if (resume && !heldResume) {
      // A dropped hash is signed again on continue, and only a lookup can tell it landed after all.
      const selfChecked = resume.canSelfCheck && (resume.outcome !== "dropped" || args.findSession !== undefined);
      if (!resume.blocked && selfChecked) {
        current.driver.continueRecovered();
        return;
      }
      heldResume = true;
      failure = {
        message:
          resume.blocked ??
          `Session ${index + 1} of the group may already be on chain, and continuing could pay for it twice.`,
        // Without a lookup nothing can tell the creator it is safe, so the group does not sign it again.
        retryable: !resume.blocked && args.findSession !== undefined,
      };
    }
    notify();
  }

  function runNext() {
    const fresh = record;
    if (!fresh) {
      notify();
      return;
    }
    const index = fresh.done.findIndex((d) => !d);
    const part = fresh.parts[index];
    if (!part) {
      notify();
      return;
    }

    try {
      frozenCtx(fresh);
    } catch (error) {
      halt(describeTxError(error), true);
      return;
    }

    const flowId = memberFlowId(part);
    const store = memberRunStore(index);
    const driver = createOrchestratedDeploy({
      gateway: args.gateway,
      uploader: args.uploader,
      ctx: () => frozenCtx(fresh),
      flowId,
      outcomeCount: part.draft.outcomes.length,
      sources: () => {
        const sources = args.sources(part, readRecord(args.storage, args.flowId)?.images);
        return { ...sources, metadata: { ...sources.metadata, group: part.group } };
      },
      store,
      findSession: args.findSession,
      now: args.now,
      chainTime: args.chainTime,
      // Another tab can finish this member, or reset the group, while this one uploads.
      beforeOpen: () => {
        const stored = readRecord(args.storage, args.flowId);
        if (!stored || !sameGroup(stored, fresh)) throw new Error("This group was reset in another tab.");
        if (stored.done[index]) throw new Error(`Session ${index + 1} was deployed in another tab.`);
      },
    });
    current = { index, driver, unsubscribe: driver.subscribe(() => onMember(index)) };
    heldResume = false;
    notify();

    if (store.load(flowId)) driver.recover();
    else driver.start();
  }

  function start() {
    if (current) return;
    failure = undefined;
    if (!reread()) {
      try {
        const parts = args.partition();
        write({ parts, ctx: args.ctx(), done: parts.map(() => null) });
      } catch (error) {
        failure = { message: describeTxError(error), retryable: true };
        notify();
        return;
      }
    }
    runNext();
  }

  return {
    start,

    retry() {
      if (!current) {
        start();
        return;
      }
      // The stopped member's driver knows nothing of what another tab did since.
      const stored = readRecord(args.storage, args.flowId);
      if (!stored || !record || !sameGroup(stored, record)) {
        halt("This group was reset in another tab.", false);
        return;
      }
      if (stored.done[current.index]) {
        record = stored;
        failure = undefined;
        release();
        runNext();
        return;
      }
      if (heldResume && failure?.retryable) {
        try {
          frozenCtx(record);
        } catch (error) {
          failure = { message: describeTxError(error), retryable: true };
          notify();
          return;
        }
        failure = undefined;
        current.driver.continueRecovered();
        return;
      }
      current.driver.retry();
    },

    reset() {
      if (current) current.driver.reset();
      release();
      const held = record;
      for (const part of held?.parts ?? []) memberStore.clear(memberFlowId(part));
      const stored = readRecord(args.storage, args.flowId);
      // A group another tab started is not this tab's to forget.
      if (held && stored && sameGroup(held, stored)) args.storage.removeItem(recordKey(args.flowId));
      record = null;
      failure = undefined;
      heldResume = false;
      notify();
    },

    dispose() {
      release();
    },

    getProgress: () => cached,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};

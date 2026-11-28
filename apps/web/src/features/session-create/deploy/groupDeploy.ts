import { createFlowRunStore, describeTxError, type FlowRunStorage, type TxGateway } from "@foresight/tx-orchestrator";

import type { MetadataUploader } from "@/lib/atlas/types";

import { createOrchestratedDeploy, type DeploySources } from "./orchestratedDriver";
import type { DeployFailure, MarketDeployState, SessionDeployDriver, SessionDeployProgress } from "./types";
import type { SessionDeployCtx } from "../flow/types";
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

/** The frozen partition, and what each member left on chain once it completed. */
type GroupRecord = {
  parts: SplitPart[];
  done: Array<{ parentMarket?: string } | null>;
};

const recordKey = (flowId: string) => `foresight.session-create-group.${flowId}`;

function readRecord(storage: FlowRunStorage, flowId: string): GroupRecord | null {
  const raw = storage.getItem(recordKey(flowId));
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GroupRecord>;
    if (!Array.isArray(parsed.parts) || !Array.isArray(parsed.done)) return null;
    if (parsed.parts.length !== parsed.done.length) return null;
    return parsed as GroupRecord;
  } catch {
    return null;
  }
}

function memberState(progress: SessionDeployProgress): MarketDeployState {
  if (progress.stage === "complete") return "success";
  if (progress.stage === "halted") return "error";
  if (progress.stage === "idle") return "pending";
  return "running";
}

export const createGroupDeploy = (args: {
  gateway: TxGateway;
  uploader: MetadataUploader;
  ctx: () => SessionDeployCtx;
  /** Holds the frozen partition and each member's run. */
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
}): GroupDeployDriver => {
  const memberStore = createFlowRunStore({ storage: args.storage, now: args.now });
  const memberFlowId = (part: SplitPart) => `${args.flowId}/${part.group.key}/${part.group.index}`;
  const listeners = new Set<() => void>();

  let record = readRecord(args.storage, args.flowId);
  let current: { index: number; driver: SessionDeployDriver; unsubscribe: () => void } | null = null;
  /** A stop of the group's own, outside any member's run. */
  let failure: DeployFailure | undefined;
  /** A recovered member that may already be on chain, held until the creator continues it. */
  let heldResume = false;

  /** Stored before it is held, so a partition that failed to store is never deployed. */
  const write = (next: GroupRecord) => {
    args.storage.setItem(recordKey(args.flowId), JSON.stringify(next));
    record = next;
  };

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

  function onMember(index: number) {
    if (!record || !current || current.index !== index) return;
    const progress = current.driver.getProgress();

    if (progress.stage === "complete") {
      // The member's own run is already cleared from storage, so this is the only trace it finished.
      if (!record.done[index]) {
        write({
          ...record,
          done: record.done.map((d, i) => (i === index ? { parentMarket: progress.parentMarket } : d)),
        });
      }
      release();
      runNext();
      return;
    }

    const { resume } = progress;
    if (resume && !heldResume) {
      if (!resume.blocked && resume.canSelfCheck) {
        current.driver.continueRecovered();
        return;
      }
      heldResume = true;
      failure = {
        message:
          resume.blocked ??
          `Session ${index + 1} of the group may already be on chain, and continuing could pay for it twice.`,
        retryable: !resume.blocked,
      };
    }
    notify();
  }

  function runNext() {
    if (!record) return;
    const index = record.done.findIndex((d) => !d);
    const part = record.parts[index];
    if (!part) {
      notify();
      return;
    }

    const flowId = memberFlowId(part);
    const driver = createOrchestratedDeploy({
      gateway: args.gateway,
      uploader: args.uploader,
      ctx: args.ctx,
      flowId,
      outcomeCount: part.draft.outcomes.length,
      sources: () => {
        const sources = args.sources(part);
        return { ...sources, metadata: { ...sources.metadata, group: part.group } };
      },
      store: memberStore,
      now: args.now,
      chainTime: args.chainTime,
    });
    current = { index, driver, unsubscribe: driver.subscribe(() => onMember(index)) };
    heldResume = false;
    notify();

    if (memberStore.load(flowId)) driver.recover();
    else driver.start();
  }

  function start() {
    if (current) return;
    failure = undefined;
    if (!record) {
      try {
        const parts = args.partition();
        write({ parts, done: parts.map(() => null) });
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
      if (heldResume && current && failure?.retryable) {
        failure = undefined;
        current.driver.continueRecovered();
        return;
      }
      if (!current) {
        start();
        return;
      }
      current.driver.retry();
    },

    reset() {
      if (current) current.driver.reset();
      release();
      for (const part of record?.parts ?? []) memberStore.clear(memberFlowId(part));
      args.storage.removeItem(recordKey(args.flowId));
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

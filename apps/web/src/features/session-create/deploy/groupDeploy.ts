import {
  classifyTxError,
  createFlowRunStore,
  createTxOrchestrator,
  currentEntry,
  describeTxError,
  inFlightEntry,
  type FlowError,
  type FlowRunStorage,
  type OrchestratorRun,
  type PersistedFlowRun,
  type StepSummary,
  type TxGateway,
} from "@foresight/tx-orchestrator";

import type { MetadataUploader } from "@/lib/atlas/types";

import type { DeploySources } from "./orchestratedDriver";
import { IndexerNotReadyError } from "./sessionLookup";
import type { DeployFailure, MarketDeployState } from "./types";
import {
  createGroupHooks,
  memberOfStep,
  memberStepId,
  patchMember,
  planGroupDeploy,
  type GroupDeploySnapshot,
  type GroupHold,
} from "../flow/groupPlan";
import { deployMode } from "../flow/params";
import { STEP_ID, witnessSession } from "../flow/plan";
import { publishSessionMetadata } from "../flow/publish";
import type { SessionDeployCtx, SessionDeploySnapshot, SessionLookup } from "../flow/types";
import type { SplitPart } from "../utils/splitDraft";

export type GroupMemberProgress = {
  state: MarketDeployState;
  parentMarket?: string;
  question?: string;
  outcomes?: number;
};

export type GroupDeployProgress = {
  stage: "idle" | "running" | "halted" | "complete";
  /** One entry per part, in part order. */
  members: GroupMemberProgress[];
  failure?: DeployFailure;
  /** Documents are being published; no run exists yet. */
  preparing?: boolean;
  /** Set while a member waits for the creator to continue past an open or lost prompt. */
  held?: GroupHold["kind"];
  /** The stored run cannot be rebuilt; only Start over is offered. */
  blocked?: string;
  /** Who the run deploys from, once one exists. */
  ctx?: SessionDeployCtx;
  /** Another tab holds the group: nothing here can sign or discard it. */
  elsewhere?: boolean;
  /** An action is under way; another press is ignored until it ends. */
  busy?: boolean;
};

export type GroupDeployDriver = {
  /** Starts the group, or resumes the one held in storage. */
  start(): void;
  /** Signs the stopped member again, or continues past a held one. */
  retry(): void;
  /** Forgets the group. Sessions already on chain stay there. */
  reset(): void;
  dispose(): void;
  /** Rereads storage, for a group another tab changed. */
  sync(): void;
  getProgress(): GroupDeployProgress;
  subscribe(listener: () => void): () => void;
};

/** Which tab may drive the group. Structurally the same as predict's `RunOwnership`. */
export type GroupOwnership = {
  claim(flowId: string): Promise<(() => void) | null>;
  heldHere(flowId: string): boolean;
};

/** A send this tab may not make: no claim, or a wallet or network other than the run's. */
export class GroupSendRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GroupSendRefused";
  }
}

type Run = OrchestratorRun<GroupDeploySnapshot, SessionDeployCtx>;
type Stored = PersistedFlowRun<GroupDeploySnapshot, SessionDeployCtx>;

export const ELSEWHERE = "Another tab is deploying this group. Continue it there, or close that tab first.";

const sameCtx = (a: SessionDeployCtx, b: SessionDeployCtx) =>
  a.chainId === b.chainId &&
  a.factory.toLowerCase() === b.factory.toLowerCase() &&
  a.deployer.toLowerCase() === b.deployer.toLowerCase();

export const wrongWallet = (frozen: SessionDeployCtx) =>
  `This group deploys from ${frozen.deployer} on chain ${frozen.chainId}. Switch back to that wallet and network to continue it.`;

function checkPartition(parts: SplitPart[]): void {
  const key = parts[0]?.group.key;
  if (!key || parts.length < 2) throw new Error("A group needs at least two parts.");
  parts.forEach((part, index) => {
    if (part.group.key !== key || part.group.index !== index || part.group.count !== parts.length) {
      throw new Error("The split's parts do not form one group. Confirm the split again.");
    }
  });
}

function holdMessage(hold: GroupHold, error: FlowError | undefined): string {
  const member = memberOfStep(hold.stepId);
  const which = member ? `Session ${member.index + 1}` : "A session";
  switch (hold.kind) {
    case "unknown":
      return `${which}'s wallet prompt was open when the page closed. Reject that prompt in your wallet if it is still open, then continue: the indexer is asked first, so a session that landed is not deployed again.`;
    case "dropped":
      return `${which}'s transaction is not known to the network. Continuing asks the indexer first, then signs it again.`;
    case "uncertain":
      return `${which}'s wallet returned an error that does not say whether it sent the transaction${error ? `: ${error.message}` : "."} Continuing asks the indexer first, so a session that landed is not deployed again.`;
  }
}

const settled = (step: StepSummary) => step.outcome.status === "confirmed" || step.outcome.status === "skipped";

export function createGroupDeploy(args: {
  gateway: TxGateway;
  uploader: MetadataUploader;
  ctx: () => SessionDeployCtx;
  /** Holds the group's one run, its frozen partition included. */
  storage: FlowRunStorage;
  flowId: string;
  /** Read only when no run is stored; the run stores the partition before any member deploys. */
  partition: () => SplitPart[];
  /** One member's deploy input, built from its stored part. */
  sources: (part: SplitPart) => DeploySources;
  /** Milliseconds. */
  now?: () => number;
  /** Seconds, off the chain. */
  chainTime?: () => Promise<number>;
  /** Without one, no session-opening step can tell it already happened. */
  findSession?: SessionLookup;
  /** Without one, this driver is the only one that can claim the group. */
  ownership?: GroupOwnership;
}): GroupDeployDriver {
  const { flowId, findSession } = args;
  const now = args.now ?? (() => Date.now());
  const chainTime = args.chainTime ?? (() => Promise.resolve(Math.floor(now() / 1000)));
  const ownership = args.ownership ?? soleOwnership();
  const listeners = new Set<() => void>();

  const store = createFlowRunStore({
    storage: args.storage,
    now,
    unsettled: (run) => run.steps.some(settled) || Boolean((run.snapshot as GroupDeploySnapshot | undefined)?.hold),
  });

  /** Bumped by dispose and reset, so work begun before either stops at its next check. */
  let token = 0;
  let release: (() => void) | null = null;
  /** Let go of the claim once the open prompts settle. */
  let letGoWhenFree = false;
  let openPrompts = 0;
  let acting: { token: number } | null = null;
  const busy = () => acting !== null && acting.token === token;
  let preparing = false;
  /** A stop with no run behind it: a failed prepare, recover or claim. */
  let failure: DeployFailure | undefined;
  let blocked: string | undefined;
  let elsewhere = false;

  function letGo() {
    letGoWhenFree = false;
    release?.();
    release = null;
  }

  const gateway: TxGateway = {
    ...args.gateway,
    async sendTransaction(tx, opts) {
      if (!release || !ownership.heldHere(flowId)) throw new GroupSendRefused(ELSEWHERE);
      let live: SessionDeployCtx;
      try {
        live = args.ctx();
      } catch (error) {
        throw new GroupSendRefused(describeTxError(error));
      }
      const run = orchestrator.getRun();
      if (run && !sameCtx(live, run.ctx)) throw new GroupSendRefused(wrongWallet(run.ctx));
      const mine = token;
      const asked = inFlightEntry(run?.steps ?? []);
      openPrompts += 1;
      try {
        return await args.gateway.sendTransaction(tx, opts);
      } catch (error) {
        // Only a decline proves nothing was broadcast.
        if (mine === token && asked && orchestrator.getRun() && classifyTxError(error) !== "rejected") {
          holdUnanswered(asked.stepId);
        }
        throw error;
      } finally {
        openPrompts -= 1;
        if (openPrompts === 0 && letGoWhenFree) letGo();
      }
    },
    // Reconcile writes what it reads into whichever run is open when the read returns.
    async getReceipt(hash) {
      const mine = token;
      const receipt = await args.gateway.getReceipt(hash);
      if (mine !== token) throw new Error("This receipt was read for a group since let go of.");
      return receipt;
    },
  };

  /**
   * The orchestrator applies a rejected lookup to whichever run is open when it settles,
   * so one begun before a reset or dispose never settles.
   */
  const lookup: SessionLookup | undefined =
    findSession &&
    ((query) => {
      const mine = token;
      const never = () => new Promise<never>(() => {});
      return findSession(query).then(
        (found) => (mine === token ? found : never()),
        (error: unknown) => (mine === token ? Promise.reject(error) : never()),
      );
    });

  const hooks = createGroupHooks({ findSession: lookup });

  const orchestrator = createTxOrchestrator<GroupDeploySnapshot, SessionDeployCtx>({
    adapterId: "session-create-group",
    gateway,
    hooks,
    store,
    now,
    classifyError: (error) =>
      error instanceof IndexerNotReadyError || error instanceof GroupSendRefused ? "rpc" : classifyTxError(error),
  });

  let cached: GroupDeployProgress;
  const notify = () => {
    cached = buildProgress();
    for (const listener of listeners) listener();
  };
  orchestrator.subscribe(notify);

  function memberState(index: number, source: Run | Stored, error: FlowError | undefined): MarketDeployState {
    const steps: StepSummary[] = source.steps.filter((step) => memberOfStep(step.stepId)?.index === index);
    if (steps.length > 0 && steps.every(settled)) return "success";
    const live = "status" in source && source.status === "running" && orchestrator.getRun() === source;
    if (live && memberOfStep(currentEntry(source.steps as Run["steps"])?.stepId ?? "")?.index === index) {
      return "running";
    }
    const stoppedAt = source.snapshot.hold?.stepId ?? error?.stepId;
    if (stoppedAt && memberOfStep(stoppedAt)?.index === index) return "error";
    return "pending";
  }

  /** Every stop is retryable: members already on chain are settled, and only a press resumes a failed run. */
  function runFailure(source: Run | Stored): DeployFailure | undefined {
    const error = source.status === "paused" || source.status === "failed" ? source.error : undefined;
    if (source.snapshot.hold) return { message: holdMessage(source.snapshot.hold, error), retryable: true };
    if (error) return { message: error.message, retryable: true, hash: error.hash };
    return undefined;
  }

  function buildProgress(): GroupDeployProgress {
    const run = orchestrator.getRun();
    const source: Run | Stored | null = run ?? store.load<GroupDeploySnapshot, SessionDeployCtx>(flowId);
    if (!source) {
      return {
        stage: preparing ? "running" : failure ? "halted" : "idle",
        members: [],
        failure,
        preparing,
        elsewhere,
        busy: busy(),
      };
    }

    const error = source.status === "paused" || source.status === "failed" ? source.error : undefined;
    const shown = failure ?? (blocked ? { message: blocked, retryable: false } : runFailure(source));
    const stage: GroupDeployProgress["stage"] = !run
      ? shown
        ? "halted"
        : "idle"
      : run.status === "completed"
        ? "complete"
        : run.status === "running"
          ? "running"
          : "halted";

    return {
      stage,
      members: source.snapshot.members.map((member, index) => ({
        state: memberState(index, source, error),
        parentMarket: member.parentMarket,
        question: member.deploy.parent.marketName,
        outcomes: member.deploy.parent.outcomes.length,
      })),
      failure: shown,
      held: source.snapshot.hold?.kind,
      blocked,
      ctx: source.ctx,
      elsewhere,
      busy: busy(),
    };
  }
  cached = buildProgress();

  function report(next: DeployFailure | undefined) {
    failure = next;
    notify();
  }

  /** Runs `work` holding the claim. The claim is kept until reset or dispose. */
  function claimed(work: (mine: number) => Promise<void>) {
    if (acting && acting.token === token) return;
    const mine = token;
    const marker = { token: mine };
    acting = marker;
    notify();
    void (async () => {
      if (!release) {
        const taken = await ownership.claim(flowId);
        if (mine !== token) {
          taken?.();
          return;
        }
        if (!taken) {
          elsewhere = true;
          notify();
          return;
        }
        release = taken;
        elsewhere = false;
      }
      letGoWhenFree = false;
      await work(mine);
    })()
      .catch((error: unknown) => {
        if (mine === token) report({ message: describeTxError(error), retryable: true });
      })
      .finally(() => {
        if (acting !== marker) return;
        acting = null;
        notify();
      });
  }

  async function prepare(mine: number) {
    report(undefined);
    preparing = true;
    notify();

    let snapshot: GroupDeploySnapshot;
    let ctx: SessionDeployCtx;
    try {
      const parts = args.partition();
      checkPartition(parts);
      ctx = args.ctx();
      const startedAt = await chainTime();
      const sources = parts.map((part) => args.sources(part));
      const uploader = onceEachFile(args.uploader);
      const members: SessionDeploySnapshot[] = [];
      for (const [index, part] of parts.entries()) {
        if (mine !== token) return;
        const own = sources[index]!;
        const metadata = { ...own.metadata, group: part.group };
        const published = await publishSessionMetadata({
          uploader,
          images: own.images,
          metadata,
        });
        members.push({
          deploy: own.deploy,
          metadata: { ...metadata, heroImage: "", icon: undefined },
          metadataUri: published.uri,
          images: { hero: published.document.session.heroImage, icon: published.document.session.icon },
          childMarkets: [],
          mode: deployMode(own.deploy.children.length),
          startedAt,
        });
      }
      snapshot = { key: parts[0]!.group.key, startedAt, members };
    } catch (error) {
      if (mine !== token) return;
      preparing = false;
      report({ message: describeTxError(error), retryable: false });
      return;
    }

    if (mine !== token) return;
    let steps;
    try {
      steps = planGroupDeploy(snapshot, { now: now(), findSession: lookup, initial: true });
    } catch (error) {
      preparing = false;
      report({ message: describeTxError(error), retryable: false });
      return;
    }
    preparing = false;
    await orchestrator.start({ flowId, snapshot, ctx, steps });
  }

  /** Fills in a member's session id lost with a failed write, from its parent's receipt or the indexer. */
  async function witnessMissing(mine: number): Promise<boolean> {
    const run = orchestrator.getRun();
    if (!run) return false;
    for (const [index, member] of run.snapshot.members.entries()) {
      if (member.sessionId !== undefined) continue;
      const parentStep = run.steps.find(
        (step) =>
          step.stepId === memberStepId(index, STEP_ID.parent) || step.stepId === memberStepId(index, STEP_ID.atomic),
      );
      if (!parentStep || !settled(parentStep)) continue;

      if (parentStep.outcome.status === "confirmed") {
        const receipt = await args.gateway.getReceipt(parentStep.outcome.hash).catch(() => null);
        if (mine !== token) return false;
        const live = orchestrator.getRun();
        if (receipt && live && hooks.afterStep) {
          const result = await hooks.afterStep({
            ctx: live.ctx,
            snapshot: live.snapshot,
            completed: parentStep,
            receipt,
            pending: [],
          });
          if (mine !== token) return false;
          if (result?.snapshotPatch) orchestrator.updateSnapshot(result.snapshotPatch, { source: "receipt" });
        }
      }
      const after = orchestrator.getRun();
      if (lookup && after && after.snapshot.members[index]?.sessionId === undefined) {
        const seen = await witnessSession(lookup, after.ctx, after.snapshot.members[index]!).catch(() => null);
        if (mine !== token) return false;
        if (seen) orchestrator.updateSnapshot(patchMember(index, seen.snapshot), { source: "adapter" });
      }
      if (orchestrator.getRun()?.snapshot.members[index]?.sessionId === undefined) {
        report({
          message: `Session ${index + 1} is on chain, but its id could not be read back yet. Try again in a moment.`,
          retryable: true,
        });
        return false;
      }
    }
    return true;
  }

  function setHold(hold: GroupHold | undefined) {
    orchestrator.updateSnapshot(
      (prev) => {
        const next = { ...prev, hold };
        if (!hold) delete next.hold;
        return next;
      },
      { source: "adapter", durable: true },
    );
  }

  function holdUnanswered(stepId: string) {
    try {
      setHold({ stepId, kind: "uncertain" });
    } catch {
      // The step is still stored awaiting a signature, which a reload holds as well.
    }
  }

  /** Lets go of a restored run whose checks failed, leaving its record for the next attempt. */
  function abandonRestore(error: unknown) {
    orchestrator.dispose();
    report({ message: describeTxError(error), retryable: true });
  }

  async function recover(mine: number, stored: Stored) {
    report(undefined);
    blocked = undefined;
    try {
      orchestrator.restore({
        flowId,
        steps: planGroupDeploy(stored.snapshot, { now: now(), findSession: lookup, initial: false }),
      });
    } catch (error) {
      blocked = describeTxError(error);
      notify();
      return;
    }

    const flying = inFlightEntry(orchestrator.getRun()?.steps ?? []);
    if (flying?.outcome.status === "awaiting-signature" && !orchestrator.getRun()?.snapshot.hold) {
      try {
        setHold({ stepId: flying.stepId, kind: "unknown" });
      } catch (error) {
        abandonRestore(error);
        return;
      }
    }

    let reconciled;
    try {
      reconciled = await orchestrator.reconcileInFlight();
    } catch (error) {
      if (mine === token) abandonRestore(error);
      return;
    }
    if (mine !== token || !orchestrator.getRun()) return;

    if (reconciled.outcome === "unseen" && reconciled.stepId) {
      try {
        setHold({ stepId: reconciled.stepId, kind: "dropped" });
      } catch (error) {
        abandonRestore(error);
        return;
      }
      orchestrator.releaseInFlight();
    }

    if (!(await witnessMissing(mine))) return;
    await decide(mine, false);
  }

  /** @param pressed whether the creator asked to continue: only a press resumes a failed run. */
  async function decide(mine: number, pressed: boolean) {
    const run = orchestrator.getRun();
    if (mine !== token || !run) return;
    if (run.snapshot.hold || (run.status === "failed" && !pressed)) {
      notify();
      return;
    }
    if (run.status === "paused" || run.status === "failed") await orchestrator.resume();
  }

  /**
   * Whether a held member may be signed again: asked of an indexer with no lag,
   * since the held transaction may be in the newest block. Folds in what it found.
   */
  async function heldIsClear(mine: number, hold: GroupHold): Promise<boolean> {
    const member = memberOfStep(hold.stepId);
    const run = orchestrator.getRun();
    const held = member && run?.snapshot.members[member.index];
    if (!lookup || !run || !held) return true;
    const opens = member.inner === STEP_ID.parent || member.inner === STEP_ID.atomic;
    if (opens && held.sessionId !== undefined) return true;
    let seen;
    try {
      seen = await witnessSession(lookup, run.ctx, held, { maxLag: 0, branches: !opens });
    } catch (error) {
      if (mine === token) {
        report({
          message: `Session ${member.index + 1} may have landed, and the indexer cannot tell yet. ${describeTxError(error)}`,
          retryable: true,
        });
      }
      return false;
    }
    if (mine !== token) return false;
    if (seen) orchestrator.updateSnapshot(patchMember(member.index, seen.snapshot), { source: "adapter" });
    return true;
  }

  async function continueRun(mine: number) {
    const run = orchestrator.getRun();
    if (run?.status !== "paused" && run?.status !== "failed") return;
    report(undefined);
    const hold = run.snapshot.hold;
    if (hold) {
      if (!(await heldIsClear(mine, hold))) return;
      setHold(undefined);
    }
    if (!(await witnessMissing(mine))) return;
    await decide(mine, true);
  }

  function startOrRecover(mine: number) {
    const stored = store.load<GroupDeploySnapshot, SessionDeployCtx>(flowId);
    return stored ? recover(mine, stored) : prepare(mine);
  }

  return {
    start() {
      if (orchestrator.getRun() || preparing) return;
      claimed(startOrRecover);
    },

    retry() {
      claimed(async (mine) => {
        if (!orchestrator.getRun()) {
          const stored = store.load<GroupDeploySnapshot, SessionDeployCtx>(flowId);
          if (!stored) return prepare(mine);
          await recover(mine, stored);
          // The stored stop was on screen when this was pressed, so the press continues past it.
          const live = orchestrator.getRun();
          const held = live?.snapshot.hold;
          const shown = held
            ? held.stepId === stored.snapshot.hold?.stepId
            : stored.status === "failed" && live?.status === "failed";
          if (mine !== token || !live || !shown) return;
        }
        await continueRun(mine);
      });
    },

    reset() {
      token += 1;
      preparing = false;
      claimed(async () => {
        orchestrator.trash(flowId);
        failure = undefined;
        blocked = undefined;
        notify();
        if (openPrompts === 0) letGo();
        else letGoWhenFree = true;
      });
    },

    dispose() {
      token += 1;
      preparing = false;
      orchestrator.dispose();
      if (openPrompts === 0) letGo();
      else letGoWhenFree = true;
      notify();
    },

    sync: notify,

    getProgress: () => cached,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** Every member's documents name the same hero and icon, so each file is uploaded once per start. */
function onceEachFile(uploader: MetadataUploader): MetadataUploader {
  const uploads = new Map<File, Promise<string>>();
  return {
    ...uploader,
    uploadFile(file) {
      const known = uploads.get(file);
      if (known) return known;
      const upload = uploader.uploadFile(file);
      uploads.set(file, upload);
      return upload;
    },
  };
}

/** One driver, one claim: for a caller that has no way to tell tabs apart. */
function soleOwnership(): GroupOwnership {
  const held = new Set<string>();
  return {
    async claim(flowId) {
      if (held.has(flowId)) return null;
      held.add(flowId);
      return () => void held.delete(flowId);
    },
    heldHere: (flowId) => held.has(flowId),
  };
}

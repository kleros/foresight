import type { FlowRunStorage, TxGateway } from "@foresight/tx-orchestrator";

import type { MetadataUploader } from "@/lib/atlas/types";

import type { DeploySources } from "./orchestratedDriver";
import type { DeployFailure, MarketDeployState } from "./types";
import type { SessionDeployCtx } from "../flow/types";
import type { SplitPart } from "../utils/splitDraft";

export type GroupDeployProgress = {
  stage: "idle" | "running" | "halted" | "complete";
  /** One entry per part, in part order. */
  members: Array<{ state: MarketDeployState; parentMarket?: string }>;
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

export const createGroupDeploy: (args: {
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
}) => GroupDeployDriver = () => {
  throw new Error("not implemented");
};

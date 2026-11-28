import { Button } from "@kleros/ui-components-library";
import clsx from "clsx";

import { ExternalLink } from "@/components/ui/ExternalLink";
import { ForesightIcon, type ForesightIconName, type ForesightIconState } from "@/components/ui/ForesightIcon";

import { DEFAULT_CHAIN } from "@/config/chains";
import { seerMarketUrl } from "@/config/site";

import type { GroupDeployDriver, GroupDeployProgress } from "../deploy/groupDeploy";
import type { MarketDeployState } from "../deploy/types";

const MEMBER_STATE: Record<
  MarketDeployState,
  { icon: ForesightIconName; color: string; word: string; motion?: ForesightIconState }
> = {
  success: { icon: "outcome", color: "var(--fs-tone-success)", word: "created", motion: "drawing" },
  running: { icon: "pending", color: "var(--fs-text-primary)", word: "deploying", motion: "pending" },
  error: { icon: "cross", color: "var(--fs-tone-error)", word: "stopped" },
  pending: { icon: "info", color: "var(--fs-text-secondary)", word: "waiting" },
};

/** A split draft's deploy: one row per session of the group, and what can be done next. */
/** Whether the connected wallet and network are not the ones the group deploys from. */
export function otherWallet(progress: GroupDeployProgress, live: { address?: string; chainId?: number }): boolean {
  const { ctx } = progress;
  if (!ctx) return false;
  return live.address?.toLowerCase() !== ctx.deployer.toLowerCase() || live.chainId !== ctx.chainId;
}

export function GroupDeployPanel({
  progress,
  driver,
  blocked,
  live,
}: {
  progress: GroupDeployProgress;
  driver: GroupDeployDriver;
  /** Set while the wallet holds every action that could sign. */
  blocked: boolean;
  /** The connected wallet, compared against the one the group deploys from. */
  live: { address?: string; chainId?: number };
}) {
  const { members, failure, stage } = progress;
  const created = members.filter((m) => m.state === "success").length;
  const mismatch = otherWallet(progress, live);
  const cannotSign = blocked || mismatch || !!progress.busy;

  return (
    <div className="flex flex-col gap-4">
      {members.length > 0 ? (
        <div className="rounded-fs border-fs-border overflow-hidden border">
          <div className="bg-fs-surface-sunken border-fs-border flex items-baseline gap-2.5 border-b px-4 py-3">
            <span className="text-fs-text-primary text-sm font-semibold">Sessions in this group</span>
            <span className="type-caption text-fs-text-secondary">
              {created} of {members.length} created
            </span>
          </div>
          {members.map((member, i) => {
            const look = MEMBER_STATE[member.state];
            const seerUrl = member.parentMarket ? seerMarketUrl(member.parentMarket, DEFAULT_CHAIN.id) : undefined;
            return (
              <div
                key={i}
                className={clsx(
                  "flex items-center gap-3 px-4 py-2.5",
                  i > 0 && "border-fs-border border-t",
                  member.state === "running" && "bg-fs-surface-tint",
                )}
              >
                <ForesightIcon
                  name={look.icon}
                  size={16}
                  state={look.motion}
                  style={{ color: look.color, flex: "none" }}
                />
                <span className="type-label text-fs-text-primary min-w-0 flex-1 text-pretty">
                  {i + 1}. {member.question}
                  <span className="type-caption text-fs-text-secondary"> · {member.outcomes} outcomes</span>
                </span>
                {seerUrl ? <ExternalLink href={seerUrl}>Seer</ExternalLink> : null}
                <span className="type-caption min-w-17 text-right whitespace-nowrap" style={{ color: look.color }}>
                  {look.word}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}

      {progress.elsewhere ? (
        <div className="type-label text-fs-tone-warning" role="status">
          Another tab is deploying this group. Continue it there, or close that tab first.
        </div>
      ) : null}

      {mismatch && progress.ctx ? (
        <div className="type-label text-fs-tone-warning" role="status">
          This group deploys from {progress.ctx.deployer} on chain {progress.ctx.chainId}. Switch back to that wallet
          and network to continue it.
        </div>
      ) : null}

      {progress.preparing ? (
        <div className="type-label text-fs-text-secondary" role="status">
          Uploading every session&apos;s details before the first signature.
        </div>
      ) : null}

      {failure ? (
        <div className="rounded-fs bg-fs-tone-error-bg border-fs-tone-error flex gap-3.5 border px-4.5 py-4">
          <ForesightIcon name="cross" size={20} className="text-fs-tone-error" />
          <div className="min-w-0 flex-1">
            <div className="text-fs-text-primary text-sm font-semibold">
              {failure.retryable ? "Group deploy stopped" : "Group deploy cannot continue"}
            </div>
            <div className="type-label text-fs-text-primary text-pretty break-words">{failure.message}</div>
            <div className="flex flex-wrap items-center gap-4 pt-3">
              {failure.retryable ? (
                <Button
                  text={progress.held ? "Continue" : "Try again"}
                  small
                  isDisabled={cannotSign}
                  onPress={() => driver.retry()}
                />
              ) : null}
              <Button
                text="Start over"
                small
                variant={failure.retryable ? "secondary" : undefined}
                onPress={() => driver.reset()}
              />
              <span className="type-caption text-fs-text-secondary text-pretty">
                {created > 0
                  ? "Starting over forgets the group. Sessions already created stay on chain."
                  : "Nothing is on chain yet."}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {stage === "idle" && members.length > 0 ? (
        <div className="flex flex-wrap items-center gap-4">
          <Button text="Continue" isDisabled={cannotSign} onPress={() => driver.start()} />
          <Button text="Start over" small variant="secondary" onPress={() => driver.reset()} />
          <span className="type-caption text-fs-text-secondary">
            {created} of {members.length} sessions are on chain. Continuing deploys only the rest.
          </span>
        </div>
      ) : null}

      {stage === "complete" ? (
        <div className="rounded-fs bg-fs-tone-warning-bg border-fs-tone-warning flex flex-col gap-3 border px-5 py-4.5">
          <div>
            <div className="text-fs-text-primary text-base font-semibold">Deployed as {members.length} sessions</div>
            <div className="type-label text-fs-text-primary">Each needs liquidity to be tradable.</div>
          </div>
          <button
            type="button"
            onClick={() => driver.reset()}
            className="type-label text-fs-accent w-fit cursor-pointer border-none bg-transparent p-0"
          >
            Reset
          </button>
        </div>
      ) : null}
    </div>
  );
}

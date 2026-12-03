import Link from "next/link";

import { Button } from "@kleros/ui-components-library";
import clsx from "clsx";

import { ExternalLink } from "@/components/ui/ExternalLink";
import { ForesightIcon, type ForesightIconName, type ForesightIconState } from "@/components/ui/ForesightIcon";

import { DEFAULT_CHAIN } from "@/config/chains";
import { paths } from "@/config/paths";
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
  pending: { icon: "info", color: "var(--fs-text-secondary)", word: "pending" },
};

/** What Start over leaves behind, said from what the group has actually sent. */
export function startOverNote(progress: GroupDeployProgress): string {
  if (!progress.sent) return "Nothing of this group is on chain yet.";
  const leftover =
    progress.opened > 0
      ? `${progress.opened} of ${progress.members.length} sessions of this group are on chain and stay there.`
      : "A transaction of this group may already be on chain, and stays there.";
  return `${leftover} Starting over deploys a new group from the first session. Reject any wallet prompt still open first.`;
}

export function GroupDeployPanel({
  progress,
  driver,
  onStartOver,
}: {
  progress: GroupDeployProgress;
  driver: GroupDeployDriver;
  /** Called after the group is forgotten. */
  onStartOver?: () => void;
}) {
  const startOver = () => {
    driver.reset();
    onStartOver?.();
  };
  const { halt } = progress;
  const created = progress.members.filter((m) => m.state === "success").length;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-fs border-fs-border overflow-hidden border">
        <div className="bg-fs-surface-sunken border-fs-border flex items-baseline gap-2.5 border-b px-4 py-3">
          <span className="text-fs-text-primary text-sm font-semibold">Sessions in this group</span>
          <span className="type-caption text-fs-text-secondary">
            {created} of {progress.members.length} created
          </span>
        </div>
        {progress.members.map((member, i) => {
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
                Session {i + 1}: {member.question}
                <span className="text-fs-text-secondary"> · {member.outcomes} outcomes</span>
              </span>
              {seerUrl ? <ExternalLink href={seerUrl}>Seer</ExternalLink> : null}
              <span className="type-caption min-w-17 text-right whitespace-nowrap" style={{ color: look.color }}>
                {look.word}
              </span>
            </div>
          );
        })}
      </div>

      {progress.stage === "running" ? (
        <div className="type-label text-fs-text-secondary" role="status">
          {progress.uploading
            ? "Uploading every session's details. Nothing is signed until they are all up."
            : "Sign each prompt as it opens, and keep this tab open until the group is done."}
        </div>
      ) : null}

      {progress.stage === "halted" && halt ? (
        <div className="rounded-fs bg-fs-tone-error-bg border-fs-tone-error flex gap-3.5 border px-4.5 py-4">
          <ForesightIcon name={halt.kind === "held" ? "alert" : "cross"} size={20} className="text-fs-tone-error" />
          <div className="min-w-0 flex-1">
            <div className="text-fs-text-primary text-sm font-semibold">
              {halt.kind === "held" ? "Check before continuing" : "Group deploy stopped"}
            </div>
            <div className="type-label text-fs-text-primary text-pretty break-words">{halt.message}</div>
            <div className="flex flex-wrap items-center gap-4 pt-3">
              {halt.kind === "held" ? (
                <Button text="Continue" small onPress={() => driver.retry()} />
              ) : halt.kind === "stopped" ? (
                <Button text="Try again" small onPress={() => driver.retry()} />
              ) : null}
              <Button text="Start over" small variant="secondary" onPress={startOver} />
            </div>
            <div className="type-caption text-fs-text-secondary pt-2 text-pretty">{startOverNote(progress)}</div>
          </div>
        </div>
      ) : null}

      {progress.stage === "complete" ? (
        <div className="rounded-fs bg-fs-tone-warning-bg border-fs-tone-warning flex flex-col gap-3 border px-5 py-4.5">
          <div>
            <div className="text-fs-text-primary text-base font-semibold">
              Deployed {progress.members.length} sessions as one group
            </div>
            <div className="type-label text-fs-text-primary">Each needs liquidity to be tradable.</div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {progress.groupId ? (
              <Link href={paths.group.getHref(progress.groupId)} className="type-label text-fs-accent">
                Open the group page
              </Link>
            ) : null}
            <button
              type="button"
              onClick={startOver}
              className="type-label text-fs-accent cursor-pointer border-none bg-transparent p-0"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

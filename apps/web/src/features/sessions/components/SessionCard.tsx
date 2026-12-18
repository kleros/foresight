"use client";

import Link from "next/link";

import { CheckedImage } from "@/components/ui/CheckedImage";
import { StatusChip } from "@/components/ui/StatusChip";

import ArrowIcon from "@/assets/svg/arrow-right.svg";
import TradingIcon from "@/assets/svg/chart-bar.svg";
import CountdownIcon from "@/assets/svg/cronometer.svg";
import TagIcon from "@/assets/svg/tag-category.svg";

import { shortenAddress } from "@/utils/address";
import { formatUtcInstant, timeLeftUntil } from "@/utils/date";

import { paths } from "@/config/paths";

import { useSessionImage } from "@/hooks/useSessionImage";

import type { GroupCardMember, SessionStatus, SessionSummary } from "../types";
import { SessionStat } from "./SessionStat";
import { bannerStyle } from "../utils/bannerStyle";
import { groupStatus } from "../utils/sessionGroup";
import { statusChip } from "../utils/statusChip";
import { resolutionOpened } from "../utils/toSessionDetail";

/** A pending resolution read badges by date and liquidity; a failed read of either is unknown, never a guessed state. */
function listedStatus(session: GroupCardMember & Pick<SessionSummary, "tradingEndsAt">, now: Date): SessionStatus {
  if (session.resolutionUnknown) return "unknown";
  if (session.resolved) return "resolved";
  if (session.tradingEndsAt) return session.tradingEndsAt.getTime() <= now.getTime() ? "closed" : "trading";
  if (!resolutionOpened(session.closesAt, now)) return "trading";
  if (session.hasLiquidity === undefined) return "unknown";
  return session.hasLiquidity ? "trading" : "closed";
}

function cardStatus(session: SessionSummary, now: Date): SessionStatus {
  const members = session.members?.map((member) => listedStatus(member, now)) ?? [];
  return groupStatus(members) ?? listedStatus(session, now);
}

export function SessionCard({ session }: { session: SessionSummary }) {
  const { closesAt, resolved } = session;
  const now = new Date();
  const chip = statusChip[cardStatus(session, now)];
  const winners = resolved && session.winningOptionNames?.length ? session.winningOptionNames.join(", ") : null;
  const { invalid } = session;
  const hero = useSessionImage(session.heroUri);
  const noIcon = session.group ? (
    <span />
  ) : (
    <span className="type-caption text-fs-text-secondary tabular-nums">{shortenAddress(session.deployer)}</span>
  );

  return (
    <Link className="fs-session-card" href={session.href ?? paths.market.getHref(session.parentMarket)}>
      <div className="fs-session-card__inner border-gradient-purple-blue">
        <div
          ref={hero.ref}
          className="fs-session-card__banner"
          style={bannerStyle(hero.status === "ready" ? hero.src : null)}
        >
          <span className="fs-session-card__status">
            <StatusChip tone={chip.tone} label={chip.label} />
          </span>
        </div>

        <div className="fs-session-card__body">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pt-4.5">
            <div className="border-b-klerosUIComponentsSecondaryBlue flex shrink-0 flex-col items-start gap-2 border-b pb-4">
              <h3 className="text-fs-accent text-base font-semibold">{session.name}</h3>
              {invalid ? (
                <p className="text-fs-text-primary min-h-[2lh] text-sm leading-relaxed">
                  <span className="text-fs-text-secondary">Result: </span>
                  <span className="font-semibold">Invalid</span>
                </p>
              ) : winners ? (
                // takes the branch count's line as well, so four lines fit the card's fixed height at rest
                <p className="text-fs-text-primary line-clamp-4 min-h-[2lh] text-sm leading-relaxed" title={winners}>
                  <span className="text-fs-text-secondary">Selected: </span>
                  <span className="font-semibold">{winners}</span>
                </p>
              ) : (
                <p className="text-fs-text-primary line-clamp-2 min-h-[2lh] text-sm leading-relaxed">
                  {session.description}
                </p>
              )}
            </div>

            {winners || invalid ? null : (
              <div className="mt-4 flex shrink-0 items-center gap-2">
                <TagIcon className="text-fs-accent size-4 shrink-0 [&_path]:fill-current" />
                <span className="text-fs-accent text-sm font-semibold">
                  {session.branchCount} {session.branchNoun}
                </span>
              </div>
            )}

            {closesAt && !resolved ? (
              <div className="fs-session-card__reveal mt-2 flex shrink-0 flex-col gap-2">
                <SessionStat Icon={TradingIcon} label="Resolution opens">
                  {formatUtcInstant(closesAt)}
                </SessionStat>
                {resolutionOpened(closesAt, now) ? null : (
                  <SessionStat Icon={CountdownIcon} label="Countdown">
                    {timeLeftUntil(closesAt.toISOString())}
                  </SessionStat>
                )}
              </div>
            ) : null}
          </div>

          <div className="relative z-10 flex shrink-0 items-center justify-between p-6">
            {session.iconUri ? (
              <CheckedImage
                className="size-10 rounded-sm object-cover"
                uri={session.iconUri}
                alt=""
                fallback={noIcon}
              />
            ) : (
              noIcon
            )}
            <div className="flex items-center gap-2">
              <span className="text-fs-accent text-sm">View</span>
              <ArrowIcon className="text-fs-accent size-4 [&_path]:fill-current" />
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}

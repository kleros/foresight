"use client";

import { useCallback, useId, useRef, useState, type ReactNode, type RefObject } from "react";

import clsx from "clsx";

import { AnswerChip, answerText } from "@/features/sessions/components/AnswerChip";
import {
  approxCollateral,
  METRIC_TITLES,
  MetricPopup,
  type MetricKind,
} from "@/features/sessions/components/SessionMetricDialog";
import { SessionStat } from "@/features/sessions/components/SessionStat";
import type { SessionDetail, SessionOption, SessionStatus } from "@/features/sessions/types";
import { bannerStyle } from "@/features/sessions/utils/bannerStyle";
import { optionNoun } from "@/features/sessions/utils/optionNoun";
import { statusChip } from "@/features/sessions/utils/statusChip";
import { resolutionOpened } from "@/features/sessions/utils/toSessionDetail";

import { ScrollFade } from "@/components/ui/ScrollFade";
import { SectionCard } from "@/components/ui/SectionCard";
import { StatusChip } from "@/components/ui/StatusChip";

import ChartIcon from "@/assets/svg/chart-bar.svg";
import CountdownIcon from "@/assets/svg/cronometer.svg";
import VolumeIcon from "@/assets/svg/tag-category.svg";

import { formatUtcInstant, timeLeftUntil } from "@/utils/date";
import { formatEstimate } from "@/utils/formatEstimate";
import type { SessionResults } from "@/utils/sessionResults";

import { useSessionImage } from "@/hooks/useSessionImage";

import { splitDescriptions } from "./descriptions";
import type { GroupTotals, MarketPart, TotalsPart } from "./memberFigures";

/** The group's one header, laid out as a session page's: title, figures, then the card with its status and questions. */
export function GroupHeader({
  title,
  status,
  members,
  memberCount,
  totals,
  results = {},
  colors = {},
  redeem,
}: {
  /** Undefined until the members it falls back on are read. */
  title: string | undefined;
  status: SessionStatus | undefined;
  /** The members read so far, in group order. */
  members: readonly SessionDetail[];
  memberCount: number;
  totals: GroupTotals;
  /** Each resolved member's results, keyed by session id. */
  results?: Readonly<Record<string, SessionResults<SessionOption> | undefined>>;
  /** The group's colour for each event, keyed by lowercase market. */
  colors?: Readonly<Record<string, string>>;
  /** The group's Redeem control, which renders nothing until a member resolves. */
  redeem?: ReactNode;
}) {
  const questionId = useId();
  const [openMetric, setOpenMetric] = useState<GroupMetric | null>(null);
  const statButtons: Record<GroupMetric, RefObject<HTMLButtonElement>> = {
    volume: useRef<HTMLButtonElement>(null),
    notional: useRef<HTMLButtonElement>(null),
  };
  const closeMetric = useCallback(() => setOpenMetric(null), []);
  const heroUri = members.find((member) => member.heroUri)?.heroUri ?? null;
  const hero = useSessionImage(heroUri);
  const closes = members.flatMap((member) => (member.closesAt ? [member.closesAt.getTime()] : []));
  const closesAt = closes.length > 0 ? new Date(Math.max(...closes)) : null;
  const allRead = members.length === memberCount;
  const events = members.reduce((sum, member) => sum + member.outcomeCount, 0);
  const noun = optionNoun(members[0]?.itemNamePlural ?? null);
  const { market, symbol } = totals;
  if (openMetric !== null && market.state !== "read") setOpenMetric(null);
  const description = splitDescriptions(allRead ? members.map((member) => member.description) : []);
  const asked = allRead
    ? members.flatMap((member, index) =>
        members.findIndex((each) => each.question === member.question) === index
          ? [
              {
                question: member.question,
                own: description.own[index] ?? null,
                answers: members.flatMap((each) => {
                  const read = each.question === member.question ? results[each.id] : undefined;
                  return read ? [{ id: each.id, read }] : [];
                }),
              },
            ]
          : [],
      )
    : [];

  return (
    <header className="flex flex-col gap-4">
      {title ? (
        <h1 className="type-h1 text-fs-text-primary min-w-0 text-balance wrap-break-word">{title}</h1>
      ) : (
        <div className="fs-skeleton h-9 w-3/5 max-w-120" aria-busy />
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {allRead && closesAt ? (
          <SessionStat Icon={ChartIcon} label="Resolution opens">
            {formatUtcInstant(closesAt)}
          </SessionStat>
        ) : null}
        {allRead && closesAt && !resolutionOpened(closesAt, new Date()) ? (
          <SessionStat Icon={CountdownIcon} label="Countdown">
            {timeLeftUntil(closesAt.toISOString())}
          </SessionStat>
        ) : null}
        <SessionStat Icon={VolumeIcon} label={noun.charAt(0).toUpperCase() + noun.slice(1)} pending={!allRead}>
          {String(events)}
        </SessionStat>
        {GROUP_METRICS.map((kind) => (
          <SessionStat
            key={kind}
            Icon={VolumeIcon}
            label={METRIC_TITLES[kind]}
            pending={market.state === "unread"}
            onOpen={market.state === "read" ? () => setOpenMetric((open) => (open === kind ? null : kind)) : undefined}
            buttonRef={statButtons[kind]}
            expanded={openMetric === kind}
          >
            {market.state === "read" ? approxCollateral(market.amounts[kind], symbol) : "-"}
          </SessionStat>
        ))}
      </div>
      {market.state === "failed" ? <p className="type-caption text-fs-text-secondary">{NOT_READ.failed}</p> : null}
      {openMetric && market.state === "read" ? (
        <MetricPopup title={METRIC_TITLES[openMetric]} onClose={closeMetric} opener={statButtons[openMetric]}>
          <MetricBreakdown kind={openMetric} market={market} members={members} symbol={symbol} />
        </MetricPopup>
      ) : null}

      <div className="border-gradient-purple-blue bg-fs-surface relative">
        {/* without a hero image the gradient is a band along the card's top, not a 180px empty block */}
        <div
          ref={hero.ref}
          data-testid="group-banner"
          className={clsx(
            "mx-px mt-px rounded-t-[11px] bg-cover bg-center",
            heroUri && hero.status !== "failed" ? "border-fs-border h-45 border-b" : "h-2",
          )}
          style={bannerStyle(hero.status === "ready" ? hero.src : null)}
          role="presentation"
        />
        <div className="flex flex-col gap-2.5 px-4 pt-7 pb-5 md:px-6">
          {status ? (
            <div>
              <StatusChip tone={statusChip[status].tone} label={statusChip[status].label} />
            </div>
          ) : (
            <div className="fs-skeleton h-6 w-24" aria-busy />
          )}
          {description.shared ? (
            <p className="text-fs-text-secondary text-sm leading-relaxed">{description.shared}</p>
          ) : null}
          {asked.length > 0 ? (
            <ol className="divide-fs-border flex flex-col divide-y">
              {asked.map(({ question, own, answers }, index) => (
                <li key={question} className="flex gap-3 py-3 first:pt-1 last:pb-1">
                  <span
                    aria-hidden
                    className="bg-fs-surface-tint text-fs-text-secondary flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums"
                  >
                    {index + 1}
                  </span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <p
                      id={`${questionId}-${index}`}
                      className="text-fs-text-primary text-lg font-semibold text-pretty wrap-break-word"
                    >
                      {question}
                    </p>
                    {own ? <p className="text-fs-text-secondary text-sm leading-relaxed">{own}</p> : null}
                    <Answers reads={answers} colors={colors} labelledBy={`${questionId}-${index}`} />
                  </div>
                </li>
              ))}
            </ol>
          ) : null}
          {/* hidden while empty, as the session page's row is when Redeem renders nothing */}
          <div className="border-fs-border flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 empty:hidden">
            {redeem}
          </div>
        </div>
      </div>
    </header>
  );
}

type GroupMetric = Extract<MetricKind, "volume" | "notional">;

const GROUP_METRICS: readonly GroupMetric[] = ["volume", "notional"];

/** The group's total for one volume, then each question with its own, summed over the members that ask it. */
function MetricBreakdown({
  kind,
  market,
  members,
  symbol,
}: {
  kind: GroupMetric;
  market: Extract<MarketPart, { state: "read" }>;
  members: readonly SessionDetail[];
  symbol: string | null;
}) {
  const rows = new Map<string, number>();
  for (const { session, amounts } of market.members) {
    const question = members.find((member) => member.id === session.id)?.question ?? session.name;
    rows.set(question, (rows.get(question) ?? 0) + amounts[kind]);
  }
  return (
    <>
      <p className="text-fs-popup-text pb-3 text-2xl font-semibold tabular-nums">
        {approxCollateral(market.amounts[kind], symbol)}
      </p>
      <ScrollFade
        className="landscape-phone:min-h-0 landscape-phone:flex-none w-full"
        cue="More below"
        cueTone="border-(--fs-popup-line) text-fs-popup-text-2"
        minOverflow={1}
        fadeSize={40}
      >
        <ul className="rounded-fs-panel bg-fs-popup-panel mb-4 divide-y divide-(--fs-popup-line) px-4 text-sm">
          {[...rows].map(([question, amount]) => (
            <li key={question} className="flex justify-between gap-3 py-2.5">
              <span className="text-fs-popup-text-2 min-w-0 wrap-anywhere">{question}</span>
              <span className="text-fs-popup-text shrink-0 font-semibold tabular-nums">
                {approxCollateral(amount, symbol)}
              </span>
            </li>
          ))}
        </ul>
      </ScrollFade>
    </>
  );
}

/** The results under a question, from each member that asks it: each winner's answer chip, or the Invalid pill and its payouts. */
function Answers({
  reads,
  colors,
  labelledBy,
}: {
  reads: readonly { id: string; read: SessionResults<SessionOption> }[];
  colors: Readonly<Record<string, string>>;
  labelledBy: string;
}) {
  const members = reads.map(({ id, read }) => ({
    id,
    invalidPayouts: read.invalidPayouts,
    items: read.winners.flatMap((option) => {
      const answer = answerText(read.options[option.market.toLowerCase()]);
      return answer ? [{ option, answer }] : [];
    }),
  }));
  if (members.every(({ invalidPayouts, items }) => invalidPayouts === null && items.length === 0)) return null;
  return (
    <ul aria-labelledby={labelledBy} className="flex flex-wrap items-center gap-1.5 pt-1">
      {members.map(({ id, invalidPayouts, items }) => [
        invalidPayouts !== null ? (
          <li key={`${id}-invalid`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <StatusChip tone="attention" label="Invalid" />
            <span className="type-caption text-fs-text-secondary">{invalidPayouts}</span>
          </li>
        ) : null,
        ...items.map(({ option, answer }) => (
          <li key={`${id}-${option.market}`} className="flex max-w-full min-w-0">
            <AnswerChip
              name={option.name}
              answer={answer}
              color={colors[option.market.toLowerCase()] ?? option.color}
            />
          </li>
        )),
      ])}
    </ul>
  );
}

const signed = (value: number, symbol: string | null) => {
  const sign = value >= 0.005 ? "+" : value <= -0.005 ? "-" : "";
  return `~${sign}${formatEstimate(Math.abs(value), symbol)}`;
};

const toneOf = (value: number) =>
  value >= 0.005 ? "text-fs-tone-success-text" : value <= -0.005 ? "text-fs-tone-error-text" : "text-fs-text-primary";

const NOT_READ: Record<Exclude<TotalsPart["state"], "read">, string> = {
  unread: "Loading",
  failed: "Could not read every question of this group. Reload in a moment.",
  none: "You have not traded in this group.",
};

/** The visitor's trades across the group, where the session page shows its trades: under Predict. */
export function YourTrades({
  part,
  symbol,
  connected,
}: {
  part: TotalsPart;
  symbol: string | null;
  connected: boolean;
}) {
  return (
    <section aria-label="Your trades">
      <SectionCard className="flex min-w-0 flex-col gap-2 p-4 md:px-8">
        <h2 className="text-fs-text-primary text-base font-semibold">Your trades</h2>
        {!connected ? (
          <p className="text-fs-text-secondary text-sm">Connect a wallet to see your trades.</p>
        ) : part.state === "read" ? (
          <>
            <dl className="flex flex-wrap gap-x-6 gap-y-2">
              <Figure label="Put in">{approxCollateral(part.amounts.cost, symbol)}</Figure>
              <Figure label="Positions">{approxCollateral(part.amounts.positions, symbol)}</Figure>
              <Figure label="P&L" className={toneOf(part.amounts.pnl)}>
                {signed(part.amounts.pnl, symbol)}
              </Figure>
            </dl>
            {part.partial ? (
              <p className="type-caption text-fs-text-secondary">Leaves out what could not be valued yet.</p>
            ) : null}
          </>
        ) : part.state === "unread" ? (
          <div className="fs-skeleton h-10" aria-busy aria-label={NOT_READ.unread} />
        ) : (
          <p className="text-fs-text-secondary text-sm">{NOT_READ[part.state]}</p>
        )}
      </SectionCard>
    </section>
  );
}

function Figure({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="type-caption text-fs-text-secondary">{label}</dt>
      <dd className={clsx("text-base font-semibold tabular-nums", className ?? "text-fs-text-primary")}>{children}</dd>
    </div>
  );
}

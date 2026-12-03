import { getReadableTextColor } from "@/utils/branchColor";
import type { OptionResult } from "@/utils/sessionResults";

import { shortenName } from "../utils/chartDisplay";

/** What a winner's chip states as its answer; null while its read is out. */
export function answerText(result: OptionResult | undefined): string | null {
  switch (result?.kind) {
    case "final":
      return result.text;
    case "waiting":
      return "Waiting for result";
    case "invalid":
      return "Invalid";
    case "unread":
      return "Result unknown";
    default:
      return null;
  }
}

/** A winner and its answer, as the chart legend shows an option: "name | answer" on the option's colour. */
export function AnswerChip({ name, answer, color }: { name: string; answer: string; color: string }) {
  const text = getReadableTextColor(color);
  return (
    <span
      title={`${name} | ${answer}`}
      className="rounded-base inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5 px-1.5 py-0.5 text-xs"
      style={{ backgroundColor: color, color: text }}
    >
      <span
        aria-hidden
        className="size-2 flex-none rounded-full border"
        style={{ backgroundColor: color, borderColor: text }}
      />
      <span className="min-w-0 max-w-max grow basis-0 truncate">{`${shortenName(name)} |`}</span>
      <span className="min-w-0 font-semibold wrap-anywhere tabular-nums">{answer}</span>
    </span>
  );
}

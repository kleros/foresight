import type { OptionResult } from "@/utils/sessionResults";

export interface ResultLabel {
  text: string;
  className: string;
}

/** The label beside the option's name for each result; none while the option's own read is out. */
export function resultLabel(result: OptionResult): ResultLabel | null {
  switch (result.kind) {
    case "final":
      return { text: `Result ${result.text}`, className: "text-fs-tone-success-text" };
    case "waiting":
      return { text: "Waiting for result", className: "text-fs-text-secondary" };
    case "not-selected":
      return { text: "Not selected", className: "text-fs-text-secondary" };
    case "invalid":
      return { text: "Invalid", className: "text-fs-tone-warning-text" };
    case "unread":
      return { text: "Result unknown", className: "text-fs-tone-warning-text" };
    case "loading":
      return null;
  }
}

import { isUserRejection } from "@foresight/tx-orchestrator";

type ErrorLink = { code?: unknown; message?: unknown; shortMessage?: unknown; details?: unknown; cause?: unknown };

function links(error: unknown): ErrorLink[] {
  const out: ErrorLink[] = [];
  let current: unknown = error;
  for (let depth = 0; typeof current === "object" && current !== null && depth < 10; depth++) {
    out.push(current as ErrorLink);
    current = (current as ErrorLink).cause;
  }
  return out;
}

const textOf = (link: ErrorLink) =>
  [link.shortMessage, link.message, link.details].filter((part) => typeof part === "string").join(" ");

/** The person declining, not a node: "Request rejected by upstream RPC" does not match. */
const DECLINED_TEXT = /\buser (rejected|denied|cancell?ed)\b|\b(rejected|denied|cancell?ed) by (the )?user\b/i;

const isDeclineCode = (code: unknown) => code === 4001 || code === "ACTION_REJECTED";

/**
 * Whether a failed send certainly broadcast nothing: the wallet coded or named a
 * decline, or worded one with no other error code anywhere in the chain.
 */
export function walletDeclined(error: unknown): boolean {
  if (isUserRejection(error)) return true;
  const chain = links(error);
  if (chain.some((link) => link.code !== undefined && !isDeclineCode(link.code))) return false;
  return chain.some((link) => DECLINED_TEXT.test(textOf(link)));
}

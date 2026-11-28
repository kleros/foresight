import type { FlowRunStorage } from "@foresight/tx-orchestrator";

/** Which driver may sign for a stored group. Each instance is one claimant. */
export type GroupClaim = {
  /** Takes the claim, or returns false while another claimant holds it or storage cannot tell. */
  take(): boolean;
  /** Whether this claimant holds an unexpired claim, read from storage. */
  held(): boolean;
  release(): void;
};

type Lease = { owner: string; until: number };

/** Outlives hidden-tab timer clamping, which can hold a renewal back by a minute. */
export const CLAIM_MS = 90_000;
const RENEW_MS = 15_000;

function newOwner(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A lease in the storage the group itself lives in, renewed while held.
 * localStorage has no compare-and-set, so a take is a write read back.
 */
export function createGroupClaim(args: {
  storage: FlowRunStorage;
  key: string;
  /** Milliseconds. */
  now: () => number;
  /** Called when a renewal finds the claim taken by someone else. */
  onLost?: () => void;
}): GroupClaim {
  const owner = newOwner();
  let renew: ReturnType<typeof setInterval> | null = null;

  function read(): Lease | null | undefined {
    try {
      const raw = args.storage.getItem(args.key);
      if (raw === null) return null;
      const lease = JSON.parse(raw) as Partial<Lease>;
      return typeof lease.owner === "string" && typeof lease.until === "number"
        ? { owner: lease.owner, until: lease.until }
        : null;
    } catch {
      return undefined;
    }
  }

  function write(): boolean {
    try {
      args.storage.setItem(args.key, JSON.stringify({ owner, until: args.now() + CLAIM_MS }));
      return true;
    } catch {
      return false;
    }
  }

  const ours = (lease: Lease | null | undefined) => lease?.owner === owner && lease.until > args.now();

  function stopRenewing() {
    if (renew !== null) clearInterval(renew);
    renew = null;
  }

  return {
    take() {
      const lease = read();
      if (lease === undefined) return false;
      if (lease && lease.owner !== owner && lease.until > args.now()) return false;
      if (!write() || !ours(read())) return false;

      if (renew === null) {
        renew = setInterval(() => {
          if (ours(read()) && write()) return;
          stopRenewing();
          args.onLost?.();
        }, RENEW_MS);
      }
      return true;
    },

    held: () => ours(read()),

    release() {
      stopRenewing();
      try {
        if (read()?.owner === owner) args.storage.removeItem(args.key);
      } catch {
        // the lease runs out on its own
      }
    },
  };
}

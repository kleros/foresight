import { createFlowRunStore, createMemoryStorage, type FlowRunStore, type FlowTx } from "@foresight/tx-orchestrator";
import { decodeFunctionData, isAddressEqual, parseAbi } from "viem";

import type { SwapQuoter, SwapQuoteRequest } from "@/lib/swap/types";

import { creditsBurned, groupChain, isBatch, isCreditsTransfer, isDeposit, parentSplits, sessionsOf } from "./groupChain";
import { fakeCreditsQuoter, fakeQuoter, WAD } from "../../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../../flow/__tests__/support/group";
import { planGroup, type GroupFunding, type GroupMember, type GroupRequest } from "../../../flow/group";
import type { PredictReader } from "../../../flow/types";
import { createGroupPredictRun, type GroupPredictDriver } from "../../groupDriver";
import { readJournal, type GroupJournal, type JournalEntry } from "../../groupJournal";
import { unsettledRun } from "../../interrupted";
import { createRunOwnership, type RunLocks, type RunOwnership } from "../../ownership";

export const GROUP_ID = "group-harness";
export const HOUR = 60 * 60 * 1000;

const TRANSFER = parseAbi(["function transfer(address to, uint256 amount)"]);
export const transferred = (tx: FlowTx) => decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args[1];

/** One origin's Web Locks, shared by its tabs: a lock is held until its callback's promise settles. */
export function origin() {
  const held = new Set<string>();
  const locks: RunLocks = {
    request: (async (name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) => {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({ name, mode: "exclusive" } as Lock);
      } finally {
        held.delete(name);
      }
    }) as RunLocks["request"],
    query: () => Promise.resolve({ held: [...held].map((name) => ({ name, mode: "exclusive", clientId: "" })) }),
  };
  return { held, tab: (): RunOwnership => createRunOwnership(locks) };
}

/** A wallet call as the harness saw it: which tab made it, whether that tab held the group, and whether it reviewed. */
export interface Signed {
  tx: FlowTx;
  tab: string;
  locked: boolean;
  reviewing: boolean;
}

export interface HarnessOptions {
  moved?: readonly number[];
  shares?: readonly bigint[];
  funding?: GroupFunding;
  collateral?: bigint;
  credits?: { owner: bigint; executor: bigint };
  quoter?: SwapQuoter;
}

/**
 * A group on a chain where each mined send is its own block, a store on a clock that keeps held sends, tabs over one
 * origin's locks, and members and a request a test can permute, alter or mutate in place.
 */
export function groupHarness(opts: HarnessOptions = {}) {
  const pristine = members(opts.moved ?? [1, 6, 1]);
  const shares = opts.shares ?? pristine.map(() => WAD);
  const funding = opts.funding ?? cash(shares.reduce((total, each) => total + each, 0n));
  let rejecting: (tx: FlowTx) => boolean = () => false;
  const chain = groupChain(pristine, {
    rejects: (tx) => rejecting(tx),
    ...(opts.collateral !== undefined ? { collateral: opts.collateral } : {}),
    ...(opts.credits ? { credits: opts.credits } : {}),
  });
  const reader: PredictReader = {
    ...chain.reader,
    latestBlock: () => Promise.resolve(BigInt(chain.sent.length)),
    // the send at index i mined in block i + 1
    landedSince: async (args) =>
      (await chain.reader.landedSince(args)).filter((_, index) => BigInt(index + 1) >= args.fromBlock),
  };

  let now = 1_700_000_000_000;
  let refusing: () => boolean = () => false;
  const base = createFlowRunStore({ storage: createMemoryStorage(), now: () => now, unsettled: unsettledRun });
  /** Each frozen group record, with the number of sends before it; invariants hold within one. */
  const epochs: { at: number; journal: GroupJournal }[] = [];
  const store: FlowRunStore = {
    ...base,
    save(run) {
      if (refusing()) throw new Error("Storage quota exceeded");
      if (run.flowId === GROUP_ID && base.load(GROUP_ID) === null) {
        epochs.push({ at: chain.sent.length, journal: structuredClone(run.snapshot as GroupJournal) });
      }
      base.save(run);
    },
  };

  let live: GroupMember[] = structuredClone(pristine);
  let readMembers: () => readonly GroupMember[] = () => live;
  let request: GroupRequest = groupRequest(funding, shares);
  let sendsAllowed = true;
  /** A wallet prompt left open: the send waits on the gate before the chain sees it. */
  let gate: (tx: FlowTx) => Promise<void> | undefined = () => undefined;
  let afterSend: (tx: FlowTx) => void = () => {};
  let quotesRefused: (request: SwapQuoteRequest) => boolean = () => false;
  const quoter = opts.quoter ?? fakeQuoter({ refuse: (request) => quotesRefused(request) });
  const locks = origin();
  const signed: Signed[] = [];
  const drivers: GroupPredictDriver[] = [];

  function open(tab: { name: string; ownership?: RunOwnership } = { name: "a" }) {
    const state = { reviewing: false };
    const driver = createGroupPredictRun({
      gateway: {
        ...chain.gateway,
        sendTransaction: (tx, options) => {
          signed.push({
            tx,
            tab: tab.name,
            locked: tab.ownership ? tab.ownership.heldHere(GROUP_ID) : true,
            reviewing: state.reviewing,
          });
          const send = async () => {
            const hash = await chain.gateway.sendTransaction(tx, options);
            afterSend(tx);
            return hash;
          };
          const waiting = gate(tx);
          return waiting ? waiting.then(send) : send();
        },
      },
      reader,
      quoter,
      creditsQuoter: fakeCreditsQuoter(),
      groupId: GROUP_ID,
      store,
      members: () => readMembers(),
      request: () => request,
      ...(tab.ownership ? { ownership: tab.ownership } : {}),
      maySend: () => Promise.resolve(sendsAllowed),
      now: () => now,
    });
    // a review shown stays shown until resume is pressed
    driver.subscribe(() => {
      if (driver.getProgress().stage === "review") state.reviewing = true;
    });
    const watched: GroupPredictDriver = {
      ...driver,
      resume: (held) => {
        state.reviewing = false;
        driver.resume(held);
      },
    };
    drivers.push(driver);
    return watched;
  }

  /** Every way the sends since each freeze break the group's money rules; empty when none do. */
  function violations(): string[] {
    const found: string[] = [];
    for (const [index, epoch] of epochs.entries()) {
      const sent = chain.sent.slice(epoch.at, epochs[index + 1]?.at ?? chain.sent.length);
      const { members: frozen, request: shown } = epoch.journal;
      const subs = planGroup(frozen, shown);
      const deposits = sent.filter(isDeposit);
      if (deposits.length > 1 || deposits.some((tx) => transferred(tx) !== shown.deposit)) {
        found.push(`epoch ${index}: deposits ${deposits.map(transferred).join(",")} for ${shown.deposit}`);
      }
      const credits = sent.filter(isCreditsTransfer);
      if (credits.length > 1 || credits.some((tx) => transferred(tx) !== shown.creditsFromEoa)) {
        found.push(`epoch ${index}: credits transfers ${credits.map(transferred).join(",")}`);
      }
      let burned = 0n;
      for (const sub of subs) {
        const own = sent.filter((tx) => isBatch(tx) && sessionsOf(tx, frozen).includes(sub.sessionId));
        const splits = own.flatMap((tx) =>
          parentSplits(tx, frozen).filter((split) => isAddressEqual(split.market, sub.ctx.parentMarket)),
        );
        if (splits.length > 1 || splits.some((split) => split.amount !== sub.request.collateralIn)) {
          found.push(`epoch ${index}: ${sub.sessionId} splits ${splits.map((split) => split.amount).join(",")}`);
        }
        const spent = own.reduce((total, tx) => total + creditsBurned(tx), 0n);
        if (spent > sub.request.creditsToSpend) found.push(`epoch ${index}: ${sub.sessionId} burns ${spent}`);
        burned += spent;
      }
      if (burned > shown.creditsToSpend) found.push(`epoch ${index}: burns ${burned} of ${shown.creditsToSpend}`);
      for (const tx of sent.filter(isBatch)) {
        if (sessionsOf(tx, frozen).length !== 1) found.push(`epoch ${index}: a batch names ${sessionsOf(tx, frozen)}`);
      }
    }
    for (const each of signed) {
      if (!each.locked) found.push(`tab ${each.tab} signed without the lock`);
      if (each.reviewing) found.push(`tab ${each.tab} signed between recover and resume`);
    }
    return found;
  }

  return {
    group: pristine,
    chain,
    reader,
    store,
    base,
    quoter,
    signed,
    epochs,
    open,
    tab: (name: string) => ({ name, ownership: locks.tab() }),
    locks,
    violations,
    age: (ms: number) => (now += ms),
    now: () => now,
    reject: (when: (tx: FlowTx) => boolean) => (rejecting = when),
    refuseWrites: (when: () => boolean) => (refusing = when),
    /** Refuses each quote `when` matches from now. */
    refuseQuotes: (when: (request: SwapQuoteRequest) => boolean) => (quotesRefused = when),
    allowSends: (allowed: boolean) => (sendsAllowed = allowed),
    /** Runs `then` after each send the chain takes. */
    onSend: (then: (tx: FlowTx) => void) => (afterSend = then),
    /** Holds each send `when` matches at its wallet prompt until the returned release is called. */
    holdPrompt: (when: (tx: FlowTx) => boolean) => {
      let release: () => void = () => {};
      const answered = new Promise<void>((resolve) => (release = resolve));
      gate = (tx) => (when(tx) ? answered : undefined);
      return () => {
        gate = () => undefined;
        release();
      };
    },
    /** What `members()` answers from now; the frozen record is not touched. */
    readMembers: (read: () => readonly GroupMember[]) => (readMembers = read),
    live: () => live,
    setLive: (next: GroupMember[]) => (live = next),
    request: () => request,
    setRequest: (next: GroupRequest) => (request = next),
    disposeAll: () => {
      for (const driver of drivers.splice(0)) driver.dispose();
    },
  };
}

export type GroupHarness = ReturnType<typeof groupHarness>;

const RESTING = ["complete", "halted", "review", "moved", "idle"];

/** Waits until `driver`'s progress stops changing at a resting stage. */
export async function toRest(driver: GroupPredictDriver, { quietMs = 5, timeoutMs = 4000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const before = driver.getProgress();
    await new Promise((resolve) => setTimeout(resolve, quietMs));
    if (driver.getProgress() === before && RESTING.includes(before.stage)) return before;
    if (Date.now() > deadline) throw new Error(`no rest: ${JSON.stringify(before, (_, v) => (typeof v === "bigint" ? String(v) : v))}`);
  }
}

/** The batches each session sent, by session id, in the pristine group's terms. */
export const batchesBySession = (h: GroupHarness) =>
  Object.fromEntries(
    h.group.map((member) => [
      member.sessionId,
      h.chain.sent.filter((tx) => isBatch(tx) && sessionsOf(tx, h.group).includes(member.sessionId)).length,
    ]),
  );

/** The sends that split at `sessionId`'s parent. */
export const splitsAt = (h: GroupHarness, sessionId: string) => {
  const parent = h.group.find((member) => member.sessionId === sessionId)!.ctx.parentMarket;
  return h.chain.sent.flatMap((tx) => parentSplits(tx, h.group)).filter((split) => isAddressEqual(split.market, parent));
};

/** A batch of `sessionId`'s, counted from 1 within that session. */
export function nthBatchOf(h: GroupHarness, sessionId: string, nth: number): (tx: FlowTx) => boolean {
  return (tx) => {
    if (!isBatch(tx) || !sessionsOf(tx, h.group).includes(sessionId)) return false;
    const before = h.chain.sent.filter((each) => isBatch(each) && sessionsOf(each, h.group).includes(sessionId));
    return before.length + 1 === nth;
  };
}

/** `sessionId`'s entry in the group record `store` holds under `groupId`. */
export function entryOf(store: FlowRunStore, groupId: string, sessionId: string): JournalEntry | undefined {
  const stored = readJournal(store, groupId);
  return stored && stored !== "invalid" ? stored.snapshot.entries[sessionId] : undefined;
}

/** Each entry's state in the group record, by session id; empty when there is no record. */
export function entryStates(store: FlowRunStore, groupId: string): Record<string, JournalEntry["state"]> {
  const stored = readJournal(store, groupId);
  if (!stored || stored === "invalid") return {};
  return Object.fromEntries(Object.entries(stored.snapshot.entries).map(([id, entry]) => [id, entry.state]));
}

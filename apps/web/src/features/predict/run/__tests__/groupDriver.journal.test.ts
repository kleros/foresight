import { afterEach, describe, expect, it, vi } from "vitest";

import { isBatch, isDeposit, namesAny, sessionsOf } from "./support/groupChain";
import {
  entryOf,
  entryStates,
  GROUP_ID,
  groupHarness,
  nthBatchOf,
  splitsAt,
  toRest,
  type GroupHarness,
  type HarnessOptions,
} from "./support/groupHarness";
import { addresses, fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { members, parentOf } from "../../flow/__tests__/support/group";
import { readJournal, writeJournal } from "../groupJournal";

const ATTACKER = parentOf(0xee);

const harnesses: GroupHarness[] = [];
afterEach(() => {
  for (const h of harnesses.splice(0)) h.disposeAll();
});

const harness = (opts?: HarnessOptions) => {
  const h = groupHarness(opts);
  harnesses.push(h);
  return h;
};

const ofSession = (h: GroupHarness, sessionId: string) => (tx: Parameters<typeof isBatch>[0]) =>
  isBatch(tx) && sessionsOf(tx, h.group).includes(sessionId);

describe("createGroupPredictRun plans from the frozen record, not members() (A1, A3)", () => {
  const reversed = (h: GroupHarness) => () => [...h.live()].reverse();

  it("splits session B's frozen share when members() reads [B, A] after sub-run A", async () => {
    const h = harness({ moved: [1, 1], shares: [WAD, 2n * WAD] });
    h.onSend((tx) => {
      if (ofSession(h, "session-0")(tx)) h.readMembers(reversed(h));
    });
    const driver = h.open();
    driver.start();
    await toRest(driver);

    expect(driver.getProgress().stage).toBe("complete");
    expect(splitsAt(h, "session-0").map((split) => split.amount)).toEqual([WAD]);
    expect(splitsAt(h, "session-1").map((split) => split.amount)).toEqual([2n * WAD]);
    expect(h.violations()).toEqual([]);
  });

  it("splits session B's frozen share when members() reads [B, A] at a resume after a stop", async () => {
    const h = harness({ moved: [1, 1], shares: [WAD, 2n * WAD] });
    // session B reads as gone right after A, so the group stops before B's entry opens
    h.onSend((tx) => {
      if (ofSession(h, "session-0")(tx)) h.readMembers(() => [h.live()[0]!]);
    });
    const first = h.open();
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("sessions-changed"));
    expect(entryStates(h.store, GROUP_ID)).toEqual({ "session-0": "closed", "session-1": "pending" });
    first.dispose();

    h.readMembers(reversed(h));
    const second = h.open();
    second.recover();
    await toRest(second);
    expect(second.getProgress().stage).toBe("review");
    second.resume();
    await toRest(second);

    expect(second.getProgress().stage).toBe("complete");
    expect(splitsAt(h, "session-1").map((split) => split.amount)).toEqual([2n * WAD]);
    expect(h.violations()).toEqual([]);
  });

  it("signs the frozen request and members when the inputs are mutated in place after the freeze", async () => {
    const h = harness({ moved: [1, 1], shares: [WAD, 2n * WAD] });
    h.onSend((tx) => {
      if (!isDeposit(tx)) return;
      (h.request().shares as bigint[]).reverse();
      (h.live()[1]!.options as unknown as unknown[]).length = 0;
    });
    const driver = h.open();
    driver.start();
    await toRest(driver);

    expect(splitsAt(h, "session-1").map((split) => split.amount)).toEqual([2n * WAD]);
    expect(h.violations()).toEqual([]);
  });
});

describe("createGroupPredictRun's recovery that stops (A5, T2)", () => {
  it("goes back to review on retry once the sessions read as frozen, signing nothing until resume", async () => {
    const h = harness({ moved: [1, 1] });
    const gone = () => [h.live()[0]!];
    h.onSend((tx) => {
      if (ofSession(h, "session-0")(tx)) h.readMembers(gone);
    });
    const first = h.open();
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("sessions-changed"));
    first.dispose();

    const second = h.open();
    second.recover();
    await vi.waitFor(() => expect(second.getProgress().failure?.reason).toBe("sessions-changed"));
    h.readMembers(() => h.live());
    const signed = h.chain.sent.length;
    second.retry();
    await toRest(second);

    expect(second.getProgress().stage).toBe("review");
    expect(h.chain.sent).toHaveLength(signed);
    second.resume();
    await toRest(second);
    expect(second.getProgress().stage).toBe("complete");
    expect(h.violations()).toEqual([]);
  });
});

describe("createGroupPredictRun when a sub-run's end is not written (A5, T2)", () => {
  it.each(["the store refuses the write", "the tab closes"] as const)(
    "goes on with the next sub-run from the completion tombstone when %s, splitting nothing twice",
    async (how) => {
      const h = harness({ moved: [1, 1] });
      let refused = false;
      h.refuseWrites(() => {
        const entry = entryOf(h.base, GROUP_ID, "session-0");
        if (refused || entry?.state !== "closed" || entry.end) return false;
        refused = true;
        return true;
      });
      const first = h.open();
      first.start();
      await vi.waitFor(() => expect(refused).toBe(true));
      if (how === "the tab closes") first.dispose();
      else await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("storage"));
      expect(splitsAt(h, "session-1")).toEqual([]);
      first.dispose();

      const second = h.open();
      second.recover();
      await toRest(second);
      expect(second.getProgress().subRuns.map((each) => each.state)).toEqual(["settled", "pending"]);
      second.resume();
      await toRest(second);

      expect(second.getProgress().stage).toBe("complete");
      expect(splitsAt(h, "session-0")).toHaveLength(1);
      expect(splitsAt(h, "session-1")).toHaveLength(1);
      expect(h.violations()).toEqual([]);
    },
  );
});

describe("createGroupPredictRun's one lock (A4, T2, T3)", () => {
  it("lets a second tab read elsewhere and sign nothing while the first runs a sub-run", async () => {
    const h = harness({ moved: [1, 1] });
    const release = h.holdPrompt(ofSession(h, "session-1"));
    const a = h.open(h.tab("a"));
    a.start();
    await vi.waitFor(() => expect(a.getProgress().stage).toBe("signing"));

    const b = h.open(h.tab("b"));
    b.recover();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    b.retry();
    b.start();
    await toRest(b);
    expect(b.getProgress().failure?.reason).toBe("elsewhere");

    release();
    await toRest(a);
    expect(a.getProgress().stage).toBe("complete");
    expect(h.signed.filter((each) => each.tab === "b")).toEqual([]);
    expect(h.violations()).toEqual([]);
  });

  it("keeps the group's lock after dispose until the open wallet prompt is answered", async () => {
    const h = harness({ moved: [1, 1] });
    const release = h.holdPrompt(ofSession(h, "session-1"));
    const a = h.open(h.tab("a"));
    a.start();
    await vi.waitFor(() => expect(a.getProgress().stage).toBe("signing"));
    a.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const b = h.open(h.tab("b"));
    b.recover();
    await vi.waitFor(() => expect(b.getProgress().failure?.reason).toBe("elsewhere"));
    expect(h.locks.held.has(`foresight.predict-run.${GROUP_ID}`)).toBe(true);

    release();
    await vi.waitFor(() => expect(h.locks.held.size).toBe(0));
    b.retry();
    await toRest(b);
    expect(b.getProgress().stage).toBe("review");
    expect(h.signed.filter((each) => each.tab === "b")).toEqual([]);
    b.resume();
    await toRest(b);

    // the answered prompt left its send held, and this chain's nonce reads unused, so it is not signed again
    expect(b.getProgress().failure?.reason).toBe("held");
    expect(h.signed.filter((each) => each.tab === "b")).toEqual([]);
    expect(splitsAt(h, "session-1")).toHaveLength(1);
    expect(h.violations()).toEqual([]);
  });

  it("reads prompt-open in the same tab while its disposed run's prompt is open", async () => {
    const h = harness({ moved: [1, 1] });
    h.holdPrompt(ofSession(h, "session-1"));
    const tab = h.tab("a");
    const first = h.open(tab);
    first.start();
    await vi.waitFor(() => expect(first.getProgress().stage).toBe("signing"));
    first.dispose();

    const again = h.open(tab);
    again.recover();
    await vi.waitFor(() => expect(again.getProgress().failure?.reason).toBe("prompt-open"));
    expect(h.signed).toHaveLength(3);
  });
});

describe("createGroupPredictRun's group writes (contract a, f)", () => {
  it("recreates no group record that went away before a sub-run's end", async () => {
    const own = members([1, 1])[1]!.options;
    let vanish = () => {};
    const h = harness({
      moved: [1, 1],
      quoter: fakeQuoter({
        refuse: (request) => {
          if (!namesAny([request.tokenIn, request.tokenOut], own)) return false;
          vanish();
          return true;
        },
      }),
    });
    vanish = () => h.store.clear(GROUP_ID);
    const driver = h.open();
    driver.start();
    await toRest(driver);

    expect(driver.getProgress().failure?.reason).toBe("storage");
    expect(readJournal(h.base, GROUP_ID)).toBeNull();
    expect(splitsAt(h, "session-1")).toEqual([]);
  });

  it("leaves a sub-run stopped at unlisted where it is on retry, signing nothing", async () => {
    const own = members([1, 1])[1]!.options;
    const honest = fakeQuoter();
    const h = harness({
      moved: [1, 1],
      quoter: {
        quote: async (request) => {
          const quote = await honest.quote(request);
          return namesAny([request.tokenIn, request.tokenOut], own) ? { ...quote, router: ATTACKER } : quote;
        },
      },
    });
    const driver = h.open();
    driver.start();
    await toRest(driver);
    expect(driver.getProgress().failure?.reason).toBe("unlisted");
    expect(entryStates(h.store, GROUP_ID)["session-1"]).toBe("open");
    const signed = h.signed.length;

    driver.retry();
    await toRest(driver);

    expect(driver.getProgress()).toMatchObject({ stage: "halted", failure: { reason: "unlisted" } });
    expect(h.signed).toHaveLength(signed);
  });
});

describe("createGroupPredictRun's live reads after the freeze (A3, A8, T5)", () => {
  it("takes only the account from members(), so a lie told after the check changes nothing signed", async () => {
    const h = harness({ moved: [1, 1] });
    h.onSend((tx) => {
      if (!ofSession(h, "session-0")(tx)) return;
      let reads = 0;
      // read honestly by the check before session B opens, then naming another parent
      h.readMembers(() =>
        (reads += 1) === 1
          ? h.live()
          : h
              .live()
              .map((member, index) =>
                index === 1
                  ? { ...member, ctx: { ...member.ctx, parentMarket: ATTACKER, router: addresses.owner } }
                  : member,
              ),
      );
    });
    const driver = h.open();
    driver.start();
    await toRest(driver);

    expect(driver.getProgress().stage).toBe("complete");
    expect(splitsAt(h, "session-1").map((split) => split.amount)).toEqual([WAD]);
    expect(h.violations()).toEqual([]);
  });
});

describe("createGroupPredictRun's recovery of an entry altered in storage (A8, T5)", () => {
  it("restores no sub-run whose stored options name a token its frozen session does not have", async () => {
    const h = harness({ moved: [1, 6, 1] });
    const second = nthBatchOf(h, "session-1", 2);
    let reject = true;
    h.reject((tx) => reject && second(tx));
    const first = h.open();
    first.start();
    await vi.waitFor(() => expect(first.getProgress().failure?.reason).toBe("rejected"));
    first.dispose();
    reject = false;
    const stored = readJournal(h.base, GROUP_ID);
    if (!stored || stored === "invalid") throw new Error("no group record");
    const entry = stored.snapshot.entries["session-1"];
    if (entry?.state !== "open") throw new Error("session-1 is not open");
    const [option, ...rest] = entry.run.snapshot.options;
    entry.run.snapshot = { ...entry.run.snapshot, options: [{ ...option!, upToken: ATTACKER }, ...rest] };
    writeJournal(h.base, GROUP_ID, stored.snapshot);
    const signed = h.signed.length;

    const again = h.open();
    again.recover();
    await toRest(again);

    expect(again.getProgress().failure?.reason).toBe("unknown");
    expect(h.signed).toHaveLength(signed);
  });
});

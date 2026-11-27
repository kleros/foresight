import { describe, expect, it } from "vitest";

import { encodeState } from "../codec";
import { createFlowRunStore, createMemoryStorage } from "../storage";
import type { PersistedFlowRunInput, StepSummary } from "../types";

const HOUR = 60 * 60 * 1000;

const run = (flowId: string, steps: StepSummary[] = []): PersistedFlowRunInput<{ held?: boolean }, object> => ({
  flowId,
  adapterId: "test",
  snapshot: {},
  ctx: {},
  steps,
  status: "running",
});

function harness() {
  const storage = createMemoryStorage();
  let now = 1_700_000_000_000;
  const store = createFlowRunStore({
    storage,
    now: () => now,
    unsettled: (stored) => Boolean((stored.snapshot as { held?: boolean }).held),
  });
  return { storage, store, age: () => (now += 73 * HOUR) };
}

describe("a run retained by unsettled children", () => {
  const children = [
    [
      "a submitted hash",
      run("child", [{ stepId: "send", label: "Send", outcome: { status: "submitted", hash: "0xabc" } }]),
    ],
    [
      "an open wallet prompt",
      run("child", [{ stepId: "send", label: "Send", outcome: { status: "awaiting-signature" } }]),
    ],
    ["the adapter's held send", { ...run("child"), snapshot: { held: true } }],
  ] as const;

  it.each(children)("load and list retain the parent while its child has %s", (_, child) => {
    const h = harness();
    h.store.save({ ...run("parent"), retainWhileUnsettled: ["child"] });
    h.store.save(child);
    h.age();

    expect(h.store.load("parent")).not.toBeNull();
    expect(h.store.list().map(({ flowId }) => flowId)).toEqual(["parent", "child"]);

    h.store.save(run("child"));

    expect(h.store.load("parent")).toBeNull();
    expect(h.store.list().map(({ flowId }) => flowId)).toEqual(["child"]);
    expect(h.storage.getItem("foresight.tx-flow.parent")).not.toBeNull();
  });

  it("does not retain an expired parent for unrelated or missing children", () => {
    const h = harness();
    h.store.save({ ...run("parent"), retainWhileUnsettled: ["missing", "parent"] });
    h.store.save(children[0][1]);
    h.age();

    expect(h.store.load("parent")).toBeNull();
    expect(h.store.list().map(({ flowId }) => flowId)).toEqual(["child"]);
  });

  it.each(["corrupt", "older-schema", "wrong-key"])("ignores a %s child record when checking retention", (kind) => {
    const h = harness();
    h.store.save({ ...run("parent"), retainWhileUnsettled: ["child"] });
    h.store.save(children[0][1]);
    const child = h.store.load("child")!;
    h.storage.setItem(
      "foresight.tx-flow.child",
      kind === "corrupt"
        ? "{broken"
        : encodeState({
            ...child,
            ...(kind === "older-schema" ? { version: child.version - 1 } : { flowId: "another" }),
          }),
    );
    h.age();

    expect(h.store.load("parent")).toBeNull();
    expect(h.store.list()).toEqual([]);
    expect(h.storage.keys()).toHaveLength(2);
  });
});

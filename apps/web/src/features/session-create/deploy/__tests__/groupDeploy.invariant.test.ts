import type { SessionMetadataDocument } from "@foresight/session-metadata";
import { createMemoryStorage, type FlowRunStorage } from "@foresight/tx-orchestrator";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { groupChain, groupDriver, partition, sharedLock, FLOW_ID } from "./support/groupHarness";
import { NOW_MS } from "../../flow/__tests__/support/deployFixtures";
import { fakeIpfs } from "../../flow/__tests__/support/ipfs";
import type { GroupDeployDriver } from "../groupDeploy";

const HOUR_MS = 60 * 60 * 1000;
const RUN_KEY = `foresight.tx-flow.${FLOW_ID}`;

type Tab = "a" | "b";
type Command =
  | { kind: "start" | "retry" | "reset" | "dispose" | "reopen"; tab: Tab }
  | { kind: "approve" | "reject" }
  | { kind: "breakStorage"; writes: number }
  | { kind: "advance"; hours: number };

const tab = fc.constantFrom<Tab>("a", "b");
const command: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ kind: fc.constantFrom("start", "retry", "reset", "dispose", "reopen"), tab }),
  fc.record({ kind: fc.constantFrom("approve", "reject") }),
  fc.record({ kind: fc.constant("breakStorage"), writes: fc.integer({ min: 1, max: 4 }) }),
  fc.record({ kind: fc.constant("advance"), hours: fc.constantFrom(1, 73) }),
) as fc.Arbitrary<Command>;

/** Refuses the next `writes` writes. */
function breakableStorage() {
  const inner = createMemoryStorage();
  let refusing = 0;
  const storage: FlowRunStorage = {
    ...inner,
    setItem(key, value) {
      if (refusing > 0) {
        refusing -= 1;
        throw new Error("QuotaExceededError");
      }
      inner.setItem(key, value);
    },
  };
  return { storage, refuse: (writes: number) => void (refusing = writes), inner };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function quiet(drivers: GroupDeployDriver[]) {
  for (let i = 0; i < 200; i += 1) {
    await tick();
    if (drivers.every((d) => !d.getProgress().busy)) return;
  }
}

function parentsPerPlace(chain: ReturnType<typeof groupChain>, ipfs: ReturnType<typeof fakeIpfs>) {
  const counts = new Map<string, number>();
  for (const parent of chain.parents) {
    const group = (ipfs.stored.get(parent.metadataUri) as SessionMetadataDocument | undefined)?.group;
    const place = `${group?.key}#${group?.index}`;
    counts.set(place, (counts.get(place) ?? 0) + 1);
  }
  return counts;
}

describe("Two tabs, reloads, refusals and failed writes on one group", () => {
  it("never open a member's session twice, and a stored group always shows its members", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }),
        fc.array(command, { minLength: 4, maxLength: 18 }),
        async (holdParent, commands) => {
          const store = breakableStorage();
          const ipfs = fakeIpfs();
          const chain = groupChain({ holdParent, refuse: (_fn, ask) => ask % 7 === 3 });
          const lock = sharedLock();
          let clock = NOW_MS;
          let keys = 0;
          let opener: Tab | null = null;
          let orphaned = false;
          const open = (name: Tab, generation: number) =>
            groupDriver({
              gateway: chain.gateway(),
              storage: store.storage,
              ipfs,
              findSession: chain.lookup,
              now: () => clock,
              partition: () => partition(`key-${(keys += 1)}`),
              ownership: lock.tab(`${name}${generation}`),
            });
          const generation = { a: 0, b: 0 };
          const tabs: Record<Tab, GroupDeployDriver> = { a: open("a", 0), b: open("b", 0) };

          for (const step of commands) {
            const wasPrompting = chain.prompting();
            switch (step.kind) {
              case "start":
              case "retry":
              case "reset":
                tabs[step.tab][step.kind]();
                break;
              case "dispose":
              case "reopen":
                tabs[step.tab].dispose();
                lock.close(`${step.tab}${generation[step.tab]}`);
                if (wasPrompting && opener === step.tab) orphaned = true;
                if (step.kind === "reopen") {
                  generation[step.tab] += 1;
                  tabs[step.tab] = open(step.tab, generation[step.tab]);
                }
                break;
              case "approve":
                // Approving a prompt whose page has gone is the R1 boundary, tested on its own.
                if (!orphaned) chain.approve();
                break;
              case "reject":
                chain.refuse();
                break;
              case "breakStorage":
                store.refuse(step.writes);
                break;
              case "advance":
                clock += step.hours * HOUR_MS;
                break;
            }
            await quiet([tabs.a, tabs.b]);
            if (!wasPrompting && chain.prompting()) {
              opener = tabs.a.getProgress().busy ? "a" : "b";
              orphaned = false;
            }
            if (wasPrompting && !chain.prompting()) orphaned = false;

            for (const count of parentsPerPlace(chain, ipfs).values()) expect(count).toBeLessThanOrEqual(1);

            const raw = store.inner.getItem(RUN_KEY);
            if (raw && /"(confirmed|skipped|awaiting-signature|submitted)"|"hold"/.test(raw)) {
              const probe = groupDriver({ gateway: chain.gateway(), storage: store.storage, ipfs, now: () => clock });
              expect(probe.getProgress().members).toHaveLength(3);
              probe.dispose();
            }
          }

          if (chain.prompting()) chain.refuse();
          await quiet([tabs.a, tabs.b]);
          for (const count of parentsPerPlace(chain, ipfs).values()) expect(count).toBeLessThanOrEqual(1);
          tabs.a.dispose();
          tabs.b.dispose();
        },
      ),
      { seed: 20261129, numRuns: 30 },
    );
  }, 60_000);
});

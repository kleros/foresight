import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { GroupDeployDriver } from "../groupDeploy";
import { freshWorld, groupParts, groupTab, placesOf, type SendPlan } from "./support/groupChain";

type Fault = "ok" | "decline" | "lose" | "loseUpstream" | "refuse" | "closeApproved" | "closeDeclined";
type Action = "retry" | "reload" | "reset";

const LOST = Object.assign(new Error("Internal JSON-RPC error."), { code: -32603 });
const UPSTREAM = Object.assign(new Error("Request rejected by upstream RPC."), { code: -32603 });

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Settles on a halt, a completion, or a wallet prompt left open. */
async function rest(driver: GroupDeployDriver, openPrompts: () => number) {
  for (let i = 0; i < 2_000; i += 1) {
    const { stage } = driver.getProgress();
    if (stage === "halted" || stage === "complete" || openPrompts() > 0) return;
    await tick();
  }
  throw new Error("The group never came to rest.");
}

describe("A group under any run of wallet faults, indexer lag, reloads, retries and resets", () => {
  it("opens each place in a group at most once, and finishes the last group with every place", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.constantFrom<Fault>(
            "ok",
            "ok",
            "decline",
            "lose",
            "loseUpstream",
            "refuse",
            "closeApproved",
            "closeDeclined",
          ),
          {
            maxLength: 10,
          },
        ),
        fc.integer({ min: 0, max: 3 }),
        fc.array(fc.constantFrom<Action>("retry", "retry", "reload", "reset"), { maxLength: 12 }),
        async (faults, lag, actions) => {
          const world = freshWorld({
            lag,
            plan: (ask): SendPlan => {
              const fault = faults[ask.n - 1] ?? "ok";
              if (fault === "lose") return { lose: LOST };
              if (fault === "loseUpstream") return { lose: UPSTREAM };
              if (fault === "refuse") return { refuse: UPSTREAM };
              if (fault === "closeApproved" || fault === "closeDeclined") return "hang";
              return fault;
            },
          });
          const closes = faults.filter((f) => f.startsWith("close"));
          let key = "key-0";
          let resets = 0;
          const tab = () => groupTab({ ...world, parts: () => groupParts(key) });
          let driver = tab();
          driver.start();

          for (let step = 0; step < 80; step += 1) {
            await rest(driver, world.chain.openPrompts);
            if (world.chain.openPrompts() > 0) {
              // The tab closes with the prompt open; the creator answers it afterwards.
              driver.dispose();
              if (closes.shift() === "closeApproved") world.chain.approveOpen();
              else world.chain.declineOpen();
              await tick();
              driver = tab();
              driver.start();
              continue;
            }
            if (driver.getProgress().stage === "complete") break;

            const action = actions.shift() ?? "retry";
            if (action === "reload") {
              driver.dispose();
              driver = tab();
              driver.start();
            } else if (action === "reset" && resets < 2) {
              resets += 1;
              driver.reset();
              key = `key-${resets}`;
              driver.start();
            } else {
              driver.retry();
            }
          }

          expect(driver.getProgress().stage).toBe("complete");
          const places = placesOf(world.chain, world.ipfs);
          expect(new Set(places).size).toBe(places.length);
          expect(places.filter((p) => p.startsWith(`${key}#`)).sort()).toEqual([0, 1, 2].map((i) => `${key}#${i}`));
        },
      ),
      { numRuns: 60 },
    );
  }, 120_000);
});

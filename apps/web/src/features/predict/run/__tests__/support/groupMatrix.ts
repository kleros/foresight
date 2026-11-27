/** An enumerated matrix of faults over a group run, checked against the group's money rules after every step. */
import type { FlowTx } from "@foresight/tx-orchestrator";

import { isDeposit, namesAny } from "./groupChain";
import { groupHarness, HOUR, nthBatchOf, toRest, type GroupHarness, type HarnessOptions } from "./groupHarness";
import { WAD } from "../../../flow/__tests__/support/fakes";
import type { GroupMember } from "../../../flow/group";
import type { GroupPredictDriver } from "../../groupDriver";

/** The run under test: the harness, the tab's driver, and what the faults took away. */
interface World {
  h: GroupHarness;
  tab: ReturnType<GroupHarness["tab"]>;
  driver: GroupPredictDriver;
  drained: bigint;
}

type Action = (world: World) => Promise<void> | void;

const settle = async (world: World) => {
  await toRest(world.driver);
};

/** The press the popup offers at each resting stage. */
function go(world: World) {
  const { driver } = world;
  const progress = driver.getProgress();
  if (progress.stage === "review") driver.resume();
  else if (progress.stage === "moved") driver.confirm();
  else if (progress.failure) driver.retry();
  else driver.start();
}

const ACTIONS: Record<string, Action> = {
  go,
  resume: ({ driver }) => driver.resume(),
  retry: ({ driver }) => driver.retry(),
  reset: ({ driver }) => driver.reset(),
  start: ({ driver }) => driver.start(),
  reopen: (world) => {
    world.driver.dispose();
    world.driver = world.h.open(world.tab);
    world.driver.recover();
  },
  "+1h": ({ h }) => void h.age(HOUR),
  "+71h": ({ h }) => void h.age(71 * HOUR),
  "+80h": ({ h }) => void h.age(80 * HOUR),
  "second tab": async ({ h }) => {
    const other = h.open(h.tab("b"));
    other.recover();
    await toRest(other);
    other.resume();
    other.retry();
    other.start();
    await toRest(other);
    other.dispose();
  },
  "members permuted": ({ h }) => void h.readMembers(() => [...h.live()].reverse()),
  "members altered": ({ h }) =>
    void h.readMembers(() =>
      h.live().map((member, index) =>
        index === 2 ? { ...member, ctx: { ...member.ctx, parentMarket: h.group[0]!.ctx.parentMarket } } : member,
      ),
    ),
  "inputs mutated": ({ h }) => {
    (h.request().shares as bigint[]).reverse();
    const live = h.live() as GroupMember[];
    live[1] = { ...live[1]!, options: live[1]!.options.slice(0, 1) };
  },
  "wallet drained": (world) => {
    world.drained += world.h.chain.balances.collateral;
    world.h.chain.balances.collateral = 0n;
  },
  "sends refused": ({ h }) => void h.allowSends(false),
  "quotes refused": ({ h }) => void h.refuseQuotes(() => true),
  "session-0 quotes refused": ({ h }) =>
    void h.refuseQuotes((request) => namesAny([request.tokenIn, request.tokenOut], h.group[0]!.options)),
  "write refused": ({ h }) => {
    let once = true;
    h.refuseWrites(() => {
      const refuse = once;
      once = false;
      return refuse;
    });
  },
};

/** Undoes every fault, so the run can be pressed on to its end. */
function heal(world: World) {
  const { h } = world;
  h.readMembers(() => h.live());
  h.allowSends(true);
  h.refuseQuotes(() => false);
  h.refuseWrites(() => false);
  h.chain.balances.collateral += world.drained;
  world.drained = 0n;
}

export const REJECTIONS: Record<string, (h: GroupHarness) => (tx: FlowTx) => boolean> = {
  none: () => () => false,
  deposit: () => isDeposit,
  "session-0 batch 1": (h) => nthBatchOf(h, "session-0", 1),
  "session-1 batch 1": (h) => nthBatchOf(h, "session-1", 1),
  "session-1 batch 2": (h) => nthBatchOf(h, "session-1", 2),
  "session-2 batch 1": (h) => nthBatchOf(h, "session-2", 1),
};

/** Unequal shares, so a plan read in another order or from the form splits another amount. */
const SHARES = [WAD, 2n * WAD, 3n * WAD];

export const FUNDINGS: Record<string, HarnessOptions> = {
  cash: { moved: [1, 6, 1], shares: SHARES },
  credits: {
    moved: [1, 6, 1],
    shares: SHARES,
    credits: { owner: (3n * WAD) / 2n, executor: 0n },
    funding: {
      deposit: (9n * WAD) / 2n,
      depositNative: false,
      collateralIn: (9n * WAD) / 2n,
      collateralBefore: 0n,
      creditsFromEoa: (3n * WAD) / 2n,
      creditsToSpend: (3n * WAD) / 2n,
    },
  },
};

/** How the played sequences ended, by final stage or failure, and how many froze a second record. */
export const endings: Record<string, number> = {};

const harnesses: GroupHarness[] = [];
/** Disposes every harness `play` opened; a test file calls it after each case. */
export const disposePlayed = () => {
  for (const h of harnesses.splice(0)) h.disposeAll();
};

/** Runs `actions` after a start whose `rejection` is turned down once, checking the chain after every step. */
export async function play(funding: string, rejection: string, actions: readonly string[]): Promise<string[]> {
  const h = groupHarness(FUNDINGS[funding]);
  harnesses.push(h);
  const rejects = REJECTIONS[rejection]!(h);
  let armed = true;
  h.reject((tx) => {
    if (!armed || !rejects(tx)) return false;
    armed = false;
    return true;
  });
  const tab = h.tab("a");
  const world: World = { h, tab, driver: h.open(tab), drained: 0n };
  const found: string[] = [];
  const check = (step: string) => found.push(...h.violations().map((each) => `${step}: ${each}`));

  world.driver.start();
  await settle(world);
  check("start");
  for (const name of actions) {
    await ACTIONS[name]!(world);
    await settle(world);
    check(name);
  }
  // one press while the last fault still acts
  go(world);
  await settle(world);
  check("press with faults");
  heal(world);
  for (let press = 0; press < 6 && world.driver.getProgress().stage !== "complete"; press += 1) {
    go(world);
    await settle(world);
    check(`final press ${press + 1}`);
  }
  const end = world.driver.getProgress();
  const key = `${end.failure?.reason ?? end.stage}${h.epochs.length > 1 ? " (second record)" : ""}`;
  endings[key] = (endings[key] ?? 0) + 1;
  return [...new Set(found)];
}

export const NAMES = Object.keys(ACTIONS);

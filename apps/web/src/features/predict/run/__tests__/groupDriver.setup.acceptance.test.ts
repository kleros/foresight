import { createFlowRunStore, createMemoryStorage, type FlowTx } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isCreditsTransfer, isDeposit } from "./support/groupChain";
import { fakeCreditsQuoter, fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import type { GroupRequest } from "../../flow/group";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

/** Runs a group to completion and records the funds step as the run reported it when each funding send went out. */
async function fundsAtSend(opts: {
  credits?: { owner: bigint; executor: bigint };
  request: GroupRequest;
  isFunding: (tx: FlowTx) => boolean;
}) {
  const group = members([1, 1]);
  const atSend: (string | undefined)[] = [];
  const held: { driver?: GroupPredictDriver } = {};
  const chain = groupChain(group, {
    credits: opts.credits,
    onSend: (tx) => {
      if (opts.isFunding(tx)) atSend.push(held.driver?.getProgress().setup?.funds);
    },
  });
  const driver = createGroupPredictRun({
    gateway: chain.gateway,
    reader: chain.reader,
    quoter: fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-setup-acceptance",
    store: createFlowRunStore({ storage: createMemoryStorage() }),
    members: () => group,
    request: () => opts.request,
  });
  held.driver = driver;
  drivers.push(driver);

  const seen: string[] = [];
  driver.subscribe(() => {
    const funds = driver!.getProgress().setup?.funds;
    if (funds && seen.at(-1) !== funds) seen.push(funds);
  });
  driver.start();
  await vi.waitFor(() => expect(driver!.getProgress().stage).toBe("complete"));
  return { atSend, seen, final: driver.getProgress().setup?.funds, sent: chain.sent };
}

describe("a group run's funds step", () => {
  it("A4 reports funds running while the deposit or credits transfer is in flight, and success once done", async () => {
    // a deposit of 2 sDAI
    const deposit = await fundsAtSend({
      request: groupRequest(cash(2n * WAD), [WAD, WAD]),
      isFunding: isDeposit,
    });
    expect(deposit.sent.filter(isDeposit)).toHaveLength(1);
    expect(deposit.atSend).toEqual(["running"]);
    expect(deposit.seen).toContain("running");
    expect(deposit.seen.indexOf("running")).toBeLessThan(deposit.seen.lastIndexOf("success"));
    expect(deposit.final).toBe("success");

    // 2 credits moved from the visitor to the trade wallet, with no deposit
    const credits = await fundsAtSend({
      credits: { owner: 2n * WAD, executor: 0n },
      request: groupRequest(
        {
          deposit: 0n,
          depositNative: false,
          collateralIn: 0n,
          collateralBefore: 0n,
          creditsFromEoa: 2n * WAD,
          creditsToSpend: 2n * WAD,
        },
        [WAD, WAD],
      ),
      isFunding: isCreditsTransfer,
    });
    expect(credits.sent.filter(isCreditsTransfer)).toHaveLength(1);
    expect(credits.atSend).toEqual(["running"]);
    expect(credits.final).toBe("success");

    // 3 credits + 5 sDAI: still running when the second funding send goes out
    const both = await fundsAtSend({
      credits: { owner: 3n * WAD, executor: 0n },
      request: groupRequest(
        { ...cash(5n * WAD), creditsFromEoa: 3n * WAD, creditsToSpend: 3n * WAD },
        [4n * WAD, 4n * WAD],
      ),
      isFunding: (tx) => isDeposit(tx) || isCreditsTransfer(tx),
    });
    expect(both.atSend).toEqual(["running", "running"]);
    expect(both.final).toBe("success");
  });
});

import { createFlowRunStore, createMemoryStorage } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain } from "./support/groupChain";
import { fakeCreditsQuoter, fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
});

describe("createGroupPredictRun's setup steps", () => {
  it("reports no setup before a run, and the funds step done once a run has completed", async () => {
    const group = members([1, 1]);
    const chain = groupChain(group);
    const driver = createGroupPredictRun({
      gateway: chain.gateway,
      reader: chain.reader,
      quoter: fakeQuoter(),
      creditsQuoter: fakeCreditsQuoter(),
      groupId: "group-setup",
      store: createFlowRunStore({ storage: createMemoryStorage() }),
      members: () => group,
      request: () => groupRequest(cash(2n * WAD), [WAD, WAD]),
    });
    drivers.push(driver);
    expect(driver.getProgress().setup).toBeUndefined();

    const seen: string[] = [];
    driver.subscribe(() => {
      const funds = driver.getProgress().setup?.funds;
      if (funds && seen.at(-1) !== funds) seen.push(funds);
    });
    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));

    expect(seen).toContain("running");
    expect(driver.getProgress().setup?.funds).toBe("success");
  });
});

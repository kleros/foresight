import { createFlowRunStore, createMemoryStorage } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, isBatch, sessionsOf } from "./support/groupChain";
import { fakeCreditsQuoter, fakeQuoter, WAD } from "../../flow/__tests__/support/fakes";
import { cash, groupRequest, members } from "../../flow/__tests__/support/group";
import { GroupWalletError, type GroupMember, type GroupRequest } from "../../flow/group";
import { createGroupPredictRun, type GroupPredictDriver } from "../groupDriver";

const drivers: GroupPredictDriver[] = [];
afterEach(() => {
  for (const driver of drivers.splice(0)) driver.dispose();
  vi.restoreAllMocks();
});

function run(chain: ReturnType<typeof groupChain>, read: () => readonly GroupMember[], request: () => GroupRequest) {
  const driver = createGroupPredictRun({
    gateway: chain.gateway,
    reader: chain.reader,
    quoter: fakeQuoter(),
    creditsQuoter: fakeCreditsQuoter(),
    groupId: "group-stop-causes",
    store: createFlowRunStore({ storage: createMemoryStorage() }),
    members: read,
    request,
  });
  drivers.push(driver);
  return driver;
}

describe("createGroupPredictRun's stop causes", () => {
  it("stops as disconnected, not as a changed question, when the wallet goes between sessions, and goes on once it is back", async () => {
    const group = members([1, 1]);
    let connected = true;
    const read = () => {
      if (!connected) throw new GroupWalletError("No wallet is connected on Gnosis.");
      return group;
    };
    const chain = groupChain(group, {
      onSend: (tx) => {
        if (sessionsOf(tx, group).includes("session-0")) connected = false;
      },
    });
    const driver = run(chain, read, () => groupRequest(cash(2n * WAD), [WAD, WAD]));

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure).toBeDefined());

    expect(driver.getProgress().failure).toEqual({ reason: "disconnected", retryable: true });
    expect(chain.sent.filter((tx) => sessionsOf(tx, group).includes("session-1"))).toEqual([]);

    connected = true;
    driver.retry();
    await vi.waitFor(() => expect(driver.getProgress().stage).toBe("complete"));
    expect(chain.sent.filter(isBatch).map((tx) => sessionsOf(tx, group))).toEqual([["session-0"], ["session-1"]]);
  });

  it("logs the cause of a planning error it reports as unknown", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const group = members([1, 1]);
    const chain = groupChain(group);
    // a deposit in xDAI is refused by planGroup
    const driver = run(
      chain,
      () => group,
      () => ({ ...groupRequest(cash(2n * WAD), [WAD, WAD]), depositNative: true }),
    );

    driver.start();
    await vi.waitFor(() => expect(driver.getProgress().failure).toBeDefined());

    expect(driver.getProgress().failure?.reason).toBe("unknown");
    expect(error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ name: "GroupPlanError" }));
    expect(chain.sent).toEqual([]);
  });
});

import { describe, expect, it, vi } from "vitest";

import { MAX_SESSION_OUTCOMES } from "../../utils/splitDraft";
import type { GroupDeployDriver } from "../groupDeploy";
import { freshWorld, groupParts, groupTab } from "./support/groupChain";

const settled = (driver: GroupDeployDriver) =>
  vi.waitFor(() => expect(["halted", "complete"]).toContain(driver.getProgress().stage));

describe("resumed group with a lagging RPC", () => {
  it.each([false, true])("keeps exactly three parents (RPC behind: %s)", async (behind) => {
    const world = freshWorld({
      lag: 1,
      plan: ({ fn, parentN }) =>
        fn === "openPhasedSession" && parentN === 3
          ? { lose: Object.assign(new Error("Internal JSON-RPC error."), { code: -32603 }) }
          : "ok",
    });
    const chain = {
      ...world.chain,
      chainHead: async () => (await world.chain.chainHead()) - (behind ? 1n : 0n),
    };
    const driver = groupTab({
      ...world,
      chain,
      parts: () => groupParts("lagged-rpc", Math.ceil((2 * MAX_SESSION_OUTCOMES + 1) / 3)),
    });
    driver.start();
    await settled(driver);
    expect(driver.getProgress().halt?.kind).toBe("held");
    expect(world.chain.sessions).toHaveLength(3);
    driver.retry();
    await settled(driver);
    driver.dispose();
    expect(world.chain.sessions).toHaveLength(3);
    expect(driver.getProgress().stage).toBe("complete");
  });
});

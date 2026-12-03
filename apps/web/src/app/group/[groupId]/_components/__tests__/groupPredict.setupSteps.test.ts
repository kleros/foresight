import { describe, expect, it } from "vitest";

import type { GroupPredictProgress } from "@/features/predict/run/groupDriver";

import { groupSetupSteps, groupSteps } from "../groupPredictCopy";

const WALLET = "0xdcee0000000000000000000000000000000c664f";
const SDAI = { symbol: "sDAI", decimals: 18 };
const WAD = 10n ** 18n;

const progress = (over: Partial<GroupPredictProgress>): GroupPredictProgress => ({
  stage: "signing",
  subRuns: [],
  ...over,
});

describe("the group popup's setup rows", () => {
  it("names a deployed trade wallet by its address, and says what the funds step adds", () => {
    expect(
      groupSetupSteps({ progress: null, wallet: { address: WALLET, deployed: true }, adding: "3 credits + 5 sDAI" }),
    ).toEqual([
      { key: "wallet", title: "Trade wallet", subtitle: "0xdcee...664f", view: "done" },
      { key: "funds", title: "Add funds", subtitle: "3 credits + 5 sDAI", view: "idle" },
    ]);
  });

  it("offers to create a wallet that is not deployed, and shows each step running as the run reports it", () => {
    expect(
      groupSetupSteps({
        progress: progress({ setup: { wallet: "success", funds: "running" } }),
        wallet: { address: WALLET, deployed: false },
        adding: "5 sDAI",
      }),
    ).toEqual([
      { key: "wallet", title: "Trade wallet", subtitle: "0xdcee...664f", view: "done" },
      { key: "funds", title: "Add funds", subtitle: "Confirm in your wallet", view: "running" },
    ]);
    expect(
      groupSetupSteps({ progress: null, wallet: { address: WALLET, deployed: false }, adding: "" })[0],
    ).toMatchObject({ title: "Create a trade wallet", view: "idle" });
  });

  it("marks a failed funds step, and a funds step with nothing to add as inactive", () => {
    const [, failed] = groupSetupSteps({
      progress: progress({ stage: "halted", setup: { funds: "error" } }),
      wallet: { address: WALLET, deployed: true },
      adding: "5 sDAI",
    });
    expect(failed).toMatchObject({ view: "failed" });
    const [, nothing] = groupSetupSteps({ progress: null, wallet: { address: WALLET, deployed: true }, adding: "" });
    expect(nothing).toMatchObject({ view: "inactive" });
  });
});

describe("the group popup's session rows before a run", () => {
  it("lists each session with a share and what it puts in, leaving out a session with none", () => {
    expect(
      groupSteps({
        progress: null,
        titleOf: (id) => `Session ${id}`,
        collateral: SDAI,
        planned: [
          { sessionId: "6", share: 2n * WAD },
          { sessionId: "7", share: 0n },
          { sessionId: "8", share: WAD },
        ],
      }),
    ).toEqual([
      { key: "6", title: "Session 6", subtitle: "2 sDAI", view: "idle" },
      { key: "8", title: "Session 8", subtitle: "1 sDAI", view: "idle" },
    ]);
  });
});

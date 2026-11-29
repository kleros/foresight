import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ELSEWHERE, wrongWallet, type GroupDeployDriver, type GroupDeployProgress } from "../../deploy/groupDeploy";
import { DEPLOYER, FACTORY } from "../../flow/__tests__/support/chainLogs";
import { GroupDeployPanel } from "../GroupDeployPanel";

const CTX = { chainId: 100, factory: FACTORY, deployer: DEPLOYER };
const OTHER = { address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", chainId: 100 };

const driver: GroupDeployDriver = {
  start: vi.fn(),
  retry: vi.fn(),
  reset: vi.fn(),
  dispose: vi.fn(),
  sync: vi.fn(),
  getProgress: () => ({ stage: "idle", members: [] }),
  subscribe: () => () => {},
};

const halted = (over: Partial<GroupDeployProgress>): GroupDeployProgress => ({
  stage: "halted",
  members: [
    { state: "success", question: "Q1?", outcomes: 14 },
    { state: "success", question: "Q2?", outcomes: 14 },
    { state: "error", question: "Q3?", outcomes: 14 },
  ],
  ctx: CTX,
  ...over,
});

describe("The group deploy panel", () => {
  it("says to switch back once when the refused send already says it", () => {
    render(
      <GroupDeployPanel
        progress={halted({ failure: { message: wrongWallet(CTX), retryable: true } })}
        driver={driver}
        blocked={false}
        live={OTHER}
      />,
    );
    expect(screen.getAllByText(wrongWallet(CTX))).toHaveLength(1);
  });

  it("says to switch back while nothing has failed", () => {
    render(<GroupDeployPanel progress={halted({ stage: "idle" })} driver={driver} blocked={false} live={OTHER} />);
    expect(screen.getAllByText(wrongWallet(CTX))).toHaveLength(1);
  });

  it("says another tab holds the group once when the refused send already says it", () => {
    render(
      <GroupDeployPanel
        progress={halted({ elsewhere: true, failure: { message: ELSEWHERE, retryable: true } })}
        driver={driver}
        blocked={false}
        live={{ address: DEPLOYER, chainId: 100 }}
      />,
    );
    expect(screen.getAllByText(ELSEWHERE)).toHaveLength(1);
  });
});

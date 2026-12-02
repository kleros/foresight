import { StrictMode, type ReactNode } from "react";

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_CHAIN_ID } from "@/config/chains";

import type { GroupPredictDriver } from "../../run/groupDriver";
import { useGroupPredictRun, type GroupPredictRunInput } from "../useGroupPredictRun";

vi.mock("@/lib/web3/wagmi", () => ({ wagmiConfig: {} }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/swap/lens", () => ({ createLensQuoter: () => ({}), createLensExactInputQuoter: () => ({}) }));
vi.mock("../../run/reader", () => ({ createPredictReader: () => ({}) }));

const built = vi.hoisted(() => [] as { id: string; disposed: boolean }[]);
vi.mock("../../run/groupDriver", () => ({
  createGroupPredictRun: ({ groupId }: { groupId: string }) => {
    const record = { id: groupId, disposed: false };
    const progress = { stage: "idle", subRuns: [] };
    built.push(record);
    return {
      record,
      dispose: () => void (record.disposed = true),
      getProgress: () => progress,
      subscribe: () => () => {},
    } as unknown as GroupPredictDriver;
  },
}));

const input = (owner: `0x${string}`): GroupPredictRunInput => ({
  groupId: "0xdeployer-group-1",
  owner,
  collateral: "0xaf204776c7245bF4147c2612BF6e5972Ee483701",
  credits: null,
  members: () => [],
  request: () => {
    throw new Error("not pressed");
  },
});

const strict = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
const recordOf = (driver: GroupPredictDriver | null) =>
  (driver as unknown as { record: (typeof built)[number] }).record;

describe("useGroupPredictRun", () => {
  it("hands back a driver that a strict-mode remount has not disposed", () => {
    built.length = 0;
    const { result } = renderHook(() => useGroupPredictRun(input("0x00000000000000000000000000000000000000a1")), {
      wrapper: strict,
    });
    expect(result.current.driver).not.toBeNull();
    expect(recordOf(result.current.driver).disposed).toBe(false);
  });

  it("builds a new run, keyed per owner and group, when the owner changes, and disposes the old one", () => {
    built.length = 0;
    const { result, rerender } = renderHook(({ owner }) => useGroupPredictRun(input(owner)), {
      initialProps: { owner: "0x00000000000000000000000000000000000000a1" as `0x${string}` },
    });
    const first = recordOf(result.current.driver);
    rerender({ owner: "0x00000000000000000000000000000000000000b2" });
    const second = recordOf(result.current.driver);
    expect(first.disposed).toBe(true);
    expect(second.disposed).toBe(false);
    expect([first.id, second.id]).toEqual([
      `predict-group-${DEFAULT_CHAIN_ID}-0x00000000000000000000000000000000000000a1-0xdeployer-group-1`,
      `predict-group-${DEFAULT_CHAIN_ID}-0x00000000000000000000000000000000000000b2-0xdeployer-group-1`,
    ]);
  });

  it("keeps the run through a wallet leaving the chain", () => {
    built.length = 0;
    const { result, rerender } = renderHook(
      ({ on }) => useGroupPredictRun(on ? input("0x00000000000000000000000000000000000000a1") : null),
      {
        initialProps: { on: true },
      },
    );
    const driver = result.current.driver;
    rerender({ on: false });
    expect(result.current.driver).toBe(driver);
    expect(recordOf(driver).disposed).toBe(false);
  });
});

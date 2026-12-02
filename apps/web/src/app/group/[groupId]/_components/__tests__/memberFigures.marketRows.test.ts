// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { groupTotals, type MemberFigures } from "../memberFigures";

vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));
vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));

const WAD = 10n ** 18n;

const member = (id: string, outcomeCount: number, volume: bigint, notional: bigint): MemberFigures => ({
  session: groupSession(id, outcomeCount),
  symbol: "sDAI",
  market: { volume, notional },
  visitor: "none",
});

describe("groupTotals market rows", () => {
  it("gives each member its own volumes in collateral, in group order", () => {
    const totals = groupTotals([member("1", 2, 20n * WAD, 14n * WAD), member("2", 3, 15n * WAD, 12n * WAD)]);

    if (totals.market.state !== "read") throw new Error("unread");
    expect(totals.market.members.map(({ session }) => session.id)).toEqual(["1", "2"]);
    expect(totals.market.members.map(({ amounts }) => [amounts.volume, amounts.notional])).toEqual([
      [10, 7],
      [5, 4],
    ]);
  });

  it("sums its rows to exactly the group's total", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            outcomeCount: fc.integer({ min: 1, max: 12 }),
            volume: fc.bigInt({ min: 0n, max: 10n ** 30n }),
            notional: fc.bigInt({ min: 0n, max: 10n ** 30n }),
          }),
          { minLength: 1, maxLength: 6 },
        ),
        (specs) => {
          const totals = groupTotals(
            specs.map((spec, index) => member(String(index + 1), spec.outcomeCount, spec.volume, spec.notional)),
          );
          if (totals.market.state !== "read") throw new Error("unread");
          const sum = (kind: "volume" | "notional") =>
            totals.market.state === "read"
              ? totals.market.members.reduce((total, { amounts }) => total + amounts[kind], 0)
              : NaN;
          expect(totals.market.members).toHaveLength(specs.length);
          expect(sum("volume")).toBe(totals.market.amounts.volume);
          expect(sum("notional")).toBe(totals.market.amounts.notional);
        },
      ),
    );
  });

  it("has no rows while a member is unread or failed", () => {
    expect(groupTotals([member("1", 2, WAD, WAD), undefined]).market).toEqual({ state: "unread" });
    expect(groupTotals([member("1", 2, WAD, WAD), "failed"]).market).toEqual({ state: "failed" });
  });
});

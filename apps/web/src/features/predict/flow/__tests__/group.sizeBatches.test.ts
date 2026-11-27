import { describe, expect, it } from "vitest";

import { sessionsOf } from "../../run/__tests__/support/groupChain";
import { planGroup } from "../group";
import { batchGas, sizeBatches } from "../plan";
import type { GasEstimateTx } from "../types";
import { fakeCreditsQuoter, fakeQuoter, fakeReader, WAD } from "./support/fakes";
import { groupRequest, members } from "./support/group";

/** Gnosis' block gas limit: 5 options a batch, or 4 with the credits leg. */
const BLOCK_GAS = 17_000_000n;

/** A 4-event and a 10-event session, funded from the trade wallet so the first batch can be estimated live. */
function setup(credits: bigint) {
  const group = members([4, 10]);
  const subs = planGroup(
    group,
    groupRequest(
      {
        deposit: 0n,
        depositNative: false,
        collateralIn: 14n * WAD - credits,
        collateralBefore: 14n * WAD,
        creditsFromEoa: 0n,
        creditsToSpend: credits,
      },
      [7n * WAD, 7n * WAD],
    ),
  );
  const estimated: GasEstimateTx[] = [];
  const reader = fakeReader({
    deployed: true,
    collateral: 14n * WAD,
    credits: () => credits,
    // the node estimates under the budget, so the budget's count stands
    estimateGas: (tx) => {
      estimated.push(tx);
      return Promise.resolve(batchGas(1, credits > 0n));
    },
  });
  return { group, subs, estimated, deps: { reader, quoter: fakeQuoter(), creditsQuoter: fakeCreditsQuoter() } };
}

describe("sizeBatches per sub-run (A6)", () => {
  it("sizes a 4-event and a 10-event session each for its own parent", async () => {
    const { group, subs, estimated, deps } = setup(0n);

    const sizes: number[] = [];
    for (const sub of subs) {
      const before = estimated.length;
      sizes.push(await sizeBatches(sub.ctx, sub.request, deps, BLOCK_GAS));
      const own = estimated.slice(before);
      expect(own.length).toBeGreaterThan(0);
      for (const tx of own) {
        expect(sessionsOf({ to: tx.to, data: tx.data, value: tx.value }, group)).toEqual([sub.sessionId]);
      }
    }

    expect(subs.map((sub) => sub.options.length)).toEqual([4, 10]);
    expect(sizes).toEqual([5, 5]);
    expect(subs.map((sub, index) => Math.ceil(sub.options.length / sizes[index]!))).toEqual([1, 2]);
  });

  it("sizes only the session that carries the credits leg at 4 a batch", async () => {
    const { group, subs, estimated, deps } = setup(2n * WAD);

    const credited = subs.filter((sub) => sub.request.creditsToSpend > 0n);
    expect(credited).toHaveLength(1);
    for (const sub of subs) {
      const before = estimated.length;
      const size = await sizeBatches(sub.ctx, sub.request, deps, BLOCK_GAS);
      expect(size).toBe(sub.request.creditsToSpend > 0n ? 4 : 5);
      for (const tx of estimated.slice(before)) {
        expect(sessionsOf({ to: tx.to, data: tx.data, value: tx.value }, group)).toEqual([sub.sessionId]);
      }
    }
  });
});

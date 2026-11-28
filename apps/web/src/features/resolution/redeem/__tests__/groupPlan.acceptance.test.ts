import fc from "fast-check";
import { isAddressEqual } from "viem";
import { describe, expect, it } from "vitest";

import type { ParentResolution } from "../../api/getSessionResolution";
import { planGroupTradeWalletRedeem, type GroupRedeemMember, type GroupRedeemPlan } from "../groupPlan";
import {
  CHAIN_ID,
  innerCalls,
  member,
  OPEN,
  openSession,
  OWNER,
  resolvedParent,
  standalone,
  tokenUse,
  touches,
  tradeWalletOf,
  twoWinners,
  WAD,
  type ChildState,
  type MemberSpec,
} from "./support/group";

/** Money properties: `oracle/PROPERTIES.md` R10 and R11, with R1 to R9 per member. */

const RUNS = { seed: 20261127, numRuns: 150 } as const;

const balance = fc.oneof(fc.constant(0n), fc.bigInt({ min: 1n, max: 1000n }), fc.bigInt({ min: 1n, max: 10n ** 22n }));

const childState: fc.Arbitrary<ChildState> = fc.oneof(
  fc.constant("unresolved" as const),
  fc.constant("invalid" as const),
  fc.constant("undeployed" as const),
  fc.bigInt({ min: 0n, max: 100n }).map((value) => ({ value })),
);

function parentOf(optionCount: number): fc.Arbitrary<ParentResolution> {
  return fc.oneof(
    fc.constant(OPEN),
    fc
      .array(fc.bigInt({ min: 0n, max: 3n }), { minLength: optionCount + 1, maxLength: optionCount + 1 })
      .filter((numerators) => numerators.some((each) => each !== 0n))
      .map(resolvedParent),
  );
}

/** A session of one to four options in any resolution state, holding any balances; `key` is set by the caller. */
const memberSpec: fc.Arbitrary<MemberSpec> = fc.integer({ min: 1, max: 4 }).chain((optionCount) =>
  fc.record({
    key: fc.constant(0),
    optionCount: fc.constant(optionCount),
    parent: parentOf(optionCount),
    children: fc
      .array(childState, { minLength: optionCount, maxLength: optionCount })
      .map((states) => Object.fromEntries(states.map((state, option) => [option, state]))),
    parentBalances: fc.array(balance, { minLength: optionCount + 1, maxLength: optionCount + 1 }),
    childBalances: fc
      .array(fc.tuple(balance, balance, balance), { minLength: optionCount, maxLength: optionCount })
      .map((rows) => Object.fromEntries(rows.map((row, option) => [option, [...row]]))),
  }),
);

const planGroup = (members: readonly GroupRedeemMember[]) =>
  planGroupTradeWalletRedeem({ chainId: CHAIN_ID, owner: OWNER, members });

/**
 * Each member's plan and its slice of the batch, against the single-session planner run on that member alone.
 * Members must not share a token, so each call belongs to one member.
 */
function expectEachMemberAsAlone(members: readonly GroupRedeemMember[], plan: GroupRedeemPlan) {
  const calls = innerCalls(plan.tx);
  expect(plan.members.map(({ sessionId }) => sessionId)).toEqual(members.map(({ sessionId }) => sessionId));
  let total = 0n;
  let owned = 0;
  members.forEach((each, position) => {
    const alone = standalone(each);
    const got = plan.members[position]!;
    expect(got.open, `member ${each.sessionId} open`).toBe(!each.resolution.parent.resolved);
    expect(got.parts, `member ${each.sessionId} parts`).toEqual(alone.parts);
    expect(got.waiting, `member ${each.sessionId} waiting`).toEqual(alone.waiting);
    expect(got.payout, `member ${each.sessionId} payout`).toBe(alone.payout);
    const slice = calls.filter((call) => touches(call, each));
    expect(slice, `member ${each.sessionId} calls`).toEqual(innerCalls(alone.tx));
    total += alone.payout;
    owned += slice.length;
  });
  expect(owned, "calls that belong to no member").toBe(calls.length);
  expect(plan.payout).toBe(total);
  expect(plan.tx === null).toBe(calls.length === 0);
}

describe("A1 a group with one member resolved and two open", () => {
  it("plans only the resolved member's calls and shows the open two as waiting, wherever the resolved one sits", () => {
    for (const resolved of [0, 1, 2]) {
      const members = [0, 1, 2].map((key) => member(key === resolved ? twoWinners(key) : openSession(key)));
      const plan = planGroup(members);
      const alone = standalone(members[resolved]!);

      expect(alone.tx).not.toBeNull();
      expect(plan.tx).not.toBeNull();
      expect(isAddressEqual(plan.tx!.to, tradeWalletOf(OWNER))).toBe(true);
      expect(innerCalls(plan.tx)).toEqual(innerCalls(alone.tx));
      expect(plan.payout).toBe(alone.payout);
      expect(plan.members.map(({ open }) => open)).toEqual([0, 1, 2].map((key) => key !== resolved));
      for (const [position, each] of plan.members.entries()) {
        if (position === resolved) continue;
        expect(each.parts).toEqual([]);
        expect(each.payout).toBe(0n);
      }
    }
  });

  it("gives an open member no call though its children resolved and it holds every token", () => {
    const members = [member(twoWinners(0)), member(openSession(1)), member(openSession(2))];
    const plan = planGroup(members);

    expect(innerCalls(plan.tx).filter((call) => touches(call, members[1]!) || touches(call, members[2]!))).toEqual([]);
    expect(plan.members[1]!.open).toBe(true);
    expect(plan.members[2]!.open).toBe(true);
  });

  it("plans no transaction when all three members are open, and shows each as waiting", () => {
    const plan = planGroup([0, 1, 2].map((key) => member(openSession(key))));

    expect(plan.tx).toBeNull();
    expect(plan.payout).toBe(0n);
    expect(plan.members.map(({ open, parts }) => ({ open, parts }))).toEqual([
      { open: true, parts: [] },
      { open: true, parts: [] },
      { open: true, parts: [] },
    ]);
  });

  it("does not mark a resolved member open when only its child waits", () => {
    const waitingChild: MemberSpec = { ...twoWinners(0), children: { ...twoWinners(0).children, 1: "unresolved" } };
    const members = [member(waitingChild), member(openSession(1)), member(openSession(2))];
    const plan = planGroup(members);

    expect(plan.members.map(({ open }) => open)).toEqual([false, true, true]);
    expect(plan.members[0]!.waiting).toEqual([1]);
    expectEachMemberAsAlone(members, plan);
  });
});

/** The single-session planner's cases, each set as the middle member of a group. */
const SINGLE_SESSION_CASES: Record<string, (key: number) => MemberSpec> = {
  "two winners, one loser": twoWinners,
  "a waiting winner with child tokens": (key) => ({
    ...twoWinners(key),
    children: { 0: "unresolved", 1: { value: 73n }, 2: { value: 10n } },
  }),
  "both winners waiting": (key) => ({
    ...twoWinners(key),
    children: { 0: "unresolved", 1: "unresolved", 2: { value: 10n } },
  }),
  "a waiting winner holding nothing of its child": (key) => ({
    ...twoWinners(key),
    children: { 0: "unresolved", 1: "unresolved", 2: { value: 10n } },
    childBalances: { 0: [0n, 0n, 0n], 1: [0n, 0n, 0n] },
  }),
  "a losing option's unresolved child": (key) => ({
    ...twoWinners(key),
    children: { ...twoWinners(key).children, 2: "unresolved" },
  }),
  "an INVALID child under a winner": (key) => ({ ...twoWinners(key), children: { 0: "invalid", 1: { value: 73n } } }),
  "an INVALID parent": (key) => ({ ...twoWinners(key), parent: resolvedParent([0n, 0n, 0n, 1n]) }),
  "only losing and zero-payout tokens": (key) => ({
    ...twoWinners(key),
    parentBalances: [0n, 0n, 7n * WAD, 0n],
    childBalances: { 0: [0n, 0n, 4n * WAD], 1: [0n, 0n, 0n], 2: [2n * WAD, 2n * WAD, 2n * WAD] },
  }),
  "one winner, a child floored twice": (key) => ({
    key,
    optionCount: 2,
    parent: resolvedParent([3n, 0n, 0n]),
    children: { 0: { value: 37n } },
    parentBalances: [0n, 0n, 0n],
    childBalances: { 0: [1_000_000_000_000_000_001n, 999_999_999_999_999_999n, 0n] },
  }),
  "two winners, a child floored at a third": (key) => ({
    key,
    optionCount: 3,
    parent: resolvedParent([1n, 2n, 0n, 0n]),
    children: { 1: { value: 1n } },
    parentBalances: [1n, 1n, 0n, 0n],
    childBalances: { 1: [0n, 301n, 0n] },
  }),
};

describe("A3 each member keeps its own payout flooring and waiting children", () => {
  for (const [name, spec] of Object.entries(SINGLE_SESSION_CASES)) {
    it(`plans "${name}" as the single-session planner does, between a resolved and an open member`, () => {
      const members = [member(twoWinners(0)), member(spec(1)), member(openSession(2))];
      expectEachMemberAsAlone(members, planGroup(members));
    });
  }

  it("lists one option index waiting in one member and redeems it in the other", () => {
    const waits: MemberSpec = { ...twoWinners(0), children: { 0: { value: 42n }, 1: "unresolved" } };
    const pays = twoWinners(1);
    const members = [member(waits), member(pays)];
    const plan = planGroup(members);

    expect(plan.members[0]!.waiting).toEqual([1]);
    expect(plan.members[1]!.waiting).toEqual([]);
    expectEachMemberAsAlone(members, plan);
  });

  it("floors each member's child tokens on their own, so two dust holdings pay nothing", () => {
    const dust = (key: number): MemberSpec => ({
      key,
      optionCount: 1,
      parent: resolvedParent([1n, 0n]),
      children: { 0: { value: 1n } },
      parentBalances: [0n, 0n],
      childBalances: { 0: [0n, 50n, 0n] },
    });
    const members = [member(dust(0)), member(dust(1))];
    const plan = planGroup(members);

    expect(plan.payout).toBe(0n);
    expect(plan.tx).toBeNull();
    expectEachMemberAsAlone(members, plan);
  });

  it("floors each member's child payout at its parent fraction on its own", () => {
    const half = (key: number): MemberSpec => ({
      key,
      optionCount: 2,
      parent: resolvedParent([1n, 1n, 0n]),
      children: { 0: { value: 100n } },
      parentBalances: [0n, 0n, 0n],
      childBalances: { 0: [0n, 1n, 0n] },
    });
    const members = [member(half(0)), member(half(1))];
    const plan = planGroup(members);

    expect(plan.payout).toBe(0n);
    expect(plan.tx).toBeNull();
    expectEachMemberAsAlone(members, plan);
  });

  it("plans each member as it plans alone, over generated groups", () => {
    fc.assert(
      fc.property(fc.array(memberSpec, { minLength: 2, maxLength: 4 }), (specs) => {
        const members = specs.map((spec, key) => member({ ...spec, key }));
        expectEachMemberAsAlone(members, planGroup(members));
      }),
      RUNS,
    );
  });
});

describe("A2 two members holding the same token contract", () => {
  const sharesParent = (key: number, other: number): MemberSpec => ({
    ...twoWinners(key),
    parentKey: other,
    children: { 0: { value: 17n }, 1: { value: 88n }, 2: { value: 50n } },
  });
  const sharesAll = (key: number, other: number): MemberSpec => ({
    ...twoWinners(key),
    parentKey: other,
    childKey: other,
  });

  const expectWithinBalance = (members: readonly GroupRedeemMember[], plan: GroupRedeemPlan) => {
    for (const use of tokenUse(members, innerCalls(plan.tx))) {
      expect(use.approved, `approved ${use.token}`).toBeLessThanOrEqual(use.balance);
      expect(use.redeemed, `redeemed ${use.token}`).toBeLessThanOrEqual(use.balance);
    }
  };

  it("plans no more of a shared parent token than its balance", () => {
    const members = [member(twoWinners(0)), member(sharesParent(1, 0))];
    expectWithinBalance(members, planGroup(members));
  });

  it("plans no more of each shared parent and child token than its balance", () => {
    const members = [member(twoWinners(0)), member(sharesAll(1, 0)), member(openSession(2))];
    expectWithinBalance(members, planGroup(members));
  });

  it("plans no more of a shared token than its balance, over generated balances and resolutions", () => {
    fc.assert(
      fc.property(memberSpec, fc.boolean(), fc.option(memberSpec, { nil: undefined }), (first, all, third) => {
        const a: MemberSpec = { ...first, key: 0 };
        const b: MemberSpec = all ? { ...a, key: 1, parentKey: 0, childKey: 0 } : { ...a, key: 1, parentKey: 0 };
        const specs = third ? [a, b, { ...third, key: 2 }] : [a, b];
        const members = specs.map(member);
        expectWithinBalance(members, planGroup(members));
      }),
      RUNS,
    );
  });

  it("R11 redeems each unit of a shared token once, so two members on one session's tokens pay as one", () => {
    const members = [member(twoWinners(0)), member(sharesAll(1, 0))];
    const plan = planGroup(members);
    const alone = standalone(members[0]!);

    expect(plan.payout).toBe(alone.payout);
    const once = tokenUse(members.slice(0, 1), innerCalls(alone.tx));
    const grouped = tokenUse(members, innerCalls(plan.tx));
    expect(grouped.map(({ token, redeemed }) => ({ token, redeemed }))).toEqual(
      once.map(({ token, redeemed }) => ({ token, redeemed })),
    );
  });
});

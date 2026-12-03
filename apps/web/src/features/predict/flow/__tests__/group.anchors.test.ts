import type { Address } from "viem";
import { describe, expect, it } from "vitest";

import { GroupPlanError, planGroup, sameMember, type GroupMember } from "../group";
import { addresses, WAD } from "./support/fakes";
import { cash, groupRequest, members } from "./support/group";

describe("group member contract anchors", () => {
  it.each<[string, (a: GroupMember, b: GroupMember) => GroupMember]>([
    [
      "a parent reused as another session's child",
      (a, b) => ({ ...b, ctx: { ...b.ctx, parentMarket: a.sessionOptions[0]!.childMarket } }),
    ],
    [
      "a parent reused as an untouched option's token",
      (a, b) => ({
        ...b,
        sessionOptions: b.sessionOptions.map((option, index) =>
          index === b.sessionOptions.length - 1 ? { ...option, invalidToken: a.ctx.parentMarket } : option,
        ),
      }),
    ],
    [
      "an UP token reused as another option's DOWN token",
      (a, b) => ({
        ...b,
        sessionOptions: b.sessionOptions.map((option, index) =>
          index === b.sessionOptions.length - 1 ? { ...option, downToken: a.sessionOptions[0]!.upToken } : option,
        ),
      }),
    ],
  ])("rejects %s", (_, overlap) => {
    const [a, b] = members([1, 1]);

    expect(() => planGroup([a!, overlap(a!, b!)], groupRequest(cash(2n * WAD), [WAD, WAD]))).toThrow(GroupPlanError);
  });

  it("compares checksummed and lower-case addresses as the same anchors", () => {
    const [member] = members([1]);
    const same = {
      ...member!,
      ctx: {
        ...member!.ctx,
        router: member!.ctx.router.toLowerCase() as Address,
        credits: { ...member!.ctx.credits!, manager: addresses.manager.toLowerCase() as Address },
      },
    };

    expect(sameMember(member!, same)).toBe(true);
  });
});

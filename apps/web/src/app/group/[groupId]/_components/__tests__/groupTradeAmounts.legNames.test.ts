import { describe, expect, it } from "vitest";

import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { legNames } from "../groupTradeAmounts";

const session = groupSession("31", 2) as unknown as SessionDetail;
const [first, second] = session.options;

describe("an external trade's event names", () => {
  it("names each event once, in leg order, though two swaps touch it", () => {
    expect(
      legNames(
        [session],
        [{ childMarket: first!.market }, { childMarket: second!.market }, { childMarket: first!.market }],
      ),
    ).toEqual([first!.name, second!.name]);
  });

  it("falls back to the market address for a leg outside the group", () => {
    expect(legNames([session], [{ childMarket: "0xabc" }])).toEqual(["0xabc"]);
  });
});

import { describe, expect, it } from "vitest";

import { decisionRows, type DecisionMember } from "../sessionGroup";
import { groupSession } from "./groupFixtures";

const WAD = 10n ** 18n;

const ranked = (member: DecisionMember) =>
  decisionRows([member]).map(({ outcomeIndex, price, leading, illiquid }) => ({
    outcomeIndex,
    price,
    leading,
    illiquid,
  }));

describe("decisionRows within one session", () => {
  it("ranks a priced event above one with no pool, which is flagged and never leads", () => {
    const member: DecisionMember = {
      session: groupSession("61", 3),
      status: "trading",
      prices: [
        { outcomeIndex: 1, price: 0.25, liquidity: WAD },
        { outcomeIndex: 2, price: 0.5, liquidity: WAD },
      ],
    };

    expect(ranked(member)).toEqual([
      { outcomeIndex: 2, price: 0.5, leading: true, illiquid: false },
      { outcomeIndex: 1, price: 0.25, leading: false, illiquid: false },
      { outcomeIndex: 0, price: null, leading: false, illiquid: true },
    ]);
  });

  it("keeps outcome order, with no price, leader or liquidity flag, while the prices are unread", () => {
    const member: DecisionMember = { session: groupSession("62", 3), status: "trading", prices: undefined };

    expect(ranked(member)).toEqual(
      [0, 1, 2].map((outcomeIndex) => ({ outcomeIndex, price: null, leading: false, illiquid: false })),
    );
  });

  it("leads no event where two share the top price as shown, and ranks the rest below them", () => {
    const member: DecisionMember = {
      session: groupSession("63", 3),
      status: "trading",
      prices: [
        { outcomeIndex: 0, price: 0.1, liquidity: WAD },
        { outcomeIndex: 1, price: 0.41666, liquidity: WAD },
        { outcomeIndex: 2, price: 0.416667, liquidity: WAD },
      ],
    };

    expect(ranked(member)).toEqual([
      { outcomeIndex: 1, price: 0.4167, leading: false, illiquid: false },
      { outcomeIndex: 2, price: 0.4167, leading: false, illiquid: false },
      { outcomeIndex: 0, price: 0.1, leading: false, illiquid: false },
    ]);
  });

  it("gives each price to the option with that outcome index, whatever the options' order or gaps", () => {
    const session = groupSession("64", 3);
    const member: DecisionMember = {
      // outcome 1's child is not listed, as while a session is still setting up
      session: { ...session, options: [session.options[2]!, session.options[0]!] },
      status: "trading",
      prices: [
        { outcomeIndex: 0, price: 0.6, liquidity: WAD },
        { outcomeIndex: 1, price: 0.3, liquidity: 0n },
        { outcomeIndex: 2, price: 0.1, liquidity: WAD },
      ],
    };

    expect(ranked(member)).toEqual([
      { outcomeIndex: 0, price: 0.6, leading: true, illiquid: false },
      { outcomeIndex: 2, price: 0.1, leading: false, illiquid: false },
    ]);
  });
});

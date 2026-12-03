import { cleanup, render, screen, within } from "@testing-library/react";
import { getAddress } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { GroupHeader } from "../GroupHeader";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));

function member(id: string, question: string) {
  return {
    ...groupSession(id, 2),
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: getAddress("0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1"),
    description: null,
    iconUri: null,
    heroUri: null,
    question,
    itemName: "Event",
    itemNamePlural: "Events",
    metadataResolved: true,
    deployedChildCount: 2,
    setupComplete: true,
    collateralToken: null,
    collateralSymbol: "sDAI",
    invalidToken: null,
    blocks: [],
  } satisfies SessionDetail;
}

afterEach(cleanup);

const renderCard = (members: SessionDetail[], memberCount = members.length) =>
  render(
    <GroupHeader
      title="Devcon 8 events"
      status="trading"
      members={members}
      memberCount={memberCount}
      totals={{ symbol: "sDAI", market: { state: "unread" }, visitor: { state: "unread" } }}
    />,
  );

describe("group card question list", () => {
  it("numbers a question the members share once", () => {
    renderCard([member("13", "Same?"), member("14", "Same?"), member("15", "Other?")]);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["1Same?", "2Other?"]);
  });

  it("renders no list until every member is read", () => {
    renderCard([member("13", "Same?")], 2);
    expect(screen.queryByRole("list")).toBeNull();
  });
});

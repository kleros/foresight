import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAddress } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { GroupHeader } from "../GroupHeader";
import { groupTotals } from "../memberFigures";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));

const WAD = 10n ** 18n;

function member(id: string, outcomeCount: number) {
  return {
    ...groupSession(id, outcomeCount),
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: getAddress("0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1"),
    question: `Which talks on stage ${id} rate highest?`,
    description: null,
    iconUri: null,
    heroUri: null,
    itemName: "Event",
    itemNamePlural: "Events",
    metadataResolved: true,
    deployedChildCount: outcomeCount,
    setupComplete: true,
    collateralToken: null,
    collateralSymbol: "sDAI",
    invalidToken: null,
    blocks: [],
  } satisfies SessionDetail;
}

/** Volumes in whole collateral; one underlying is 1/outcomeCount collateral. */
function renderHeader(members: { detail: SessionDetail; volume: number }[]) {
  const totals = groupTotals(
    members.map(({ detail, volume }) => {
      const underlying = BigInt(volume) * BigInt(detail.outcomeCount) * WAD;
      return { session: detail, symbol: "sDAI", market: { volume: underlying, notional: underlying }, visitor: "none" };
    }),
  );
  render(
    <GroupHeader
      title="Devcon 8 events"
      status="trading"
      members={members.map(({ detail }) => detail)}
      memberCount={members.length}
      totals={totals}
    />,
  );
}

afterEach(cleanup);

describe("group header volume dialog", () => {
  it("lists the one question of a one-member group with the total", async () => {
    const only = member("13", 4);
    renderHeader([{ detail: only, volume: 12 }]);

    await userEvent.click(screen.getByRole("button", { name: /^Volume\b/ }));

    const dialog = screen.getByRole("dialog", { name: "Volume" });
    expect(within(dialog).getByText(only.question).closest("li")?.textContent).toMatch(/~12 sDAI/);
    expect(within(dialog).getAllByText("~12 sDAI")).toHaveLength(2);
  });

  it("closes when its figure is pressed again, and marks the figure expanded while open", async () => {
    renderHeader([
      { detail: member("13", 2), volume: 10 },
      { detail: member("14", 3), volume: 5 },
    ]);
    const button = screen.getByRole("button", { name: /^Volume\b/ });

    await userEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(button);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("swaps to the other figure's dialog when it is pressed", async () => {
    renderHeader([
      { detail: member("13", 2), volume: 10 },
      { detail: member("14", 3), volume: 5 },
    ]);

    await userEvent.click(screen.getByRole("button", { name: /^Volume\b/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Notional volume\b/ }));

    expect(screen.getAllByRole("dialog").map((dialog) => dialog.getAttribute("aria-label"))).toEqual([
      "Notional volume",
    ]);
  });
});

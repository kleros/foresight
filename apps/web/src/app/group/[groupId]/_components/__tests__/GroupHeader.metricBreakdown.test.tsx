import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAddress } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { GroupHeader } from "../GroupHeader";
import { groupTotals, type GroupTotals } from "../memberFigures";

vi.mock("@/lib/web3/public-client", () => ({ publicClient: {} }));
vi.mock("@/lib/graphql/batcher", () => ({ fetchGraphql: vi.fn() }));

const WAD = 10n ** 18n;

function member(id: string, question = `Which talks on stage ${id} rate highest?`) {
  return {
    ...groupSession(id, 2),
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: getAddress("0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1"),
    question,
    description: null,
    iconUri: null,
    heroUri: null,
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

/** Volumes in whole collateral; a member of two outcomes holds two underlying per collateral. */
function totalsOf(members: { detail: SessionDetail; volume: number }[], failed = false): GroupTotals {
  return groupTotals(
    members.map(({ detail, volume }) => {
      const underlying = BigInt(volume) * 2n * WAD;
      return {
        session: detail,
        symbol: "sDAI",
        market: failed ? "failed" : { volume: underlying, notional: underlying },
        visitor: "none",
      };
    }),
  );
}

function header(members: readonly SessionDetail[], totals: GroupTotals) {
  return (
    <GroupHeader
      title="Devcon 8 events"
      status="trading"
      members={members}
      memberCount={members.length}
      totals={totals}
    />
  );
}

afterEach(cleanup);

describe("group header volume breakdown", () => {
  it("lists a question that two members ask once, with their volumes summed", async () => {
    const members = [member("13", "Which talks rate highest?"), member("14", "Which talks rate highest?")];
    render(
      header(
        members,
        totalsOf([
          { detail: members[0]!, volume: 10 },
          { detail: members[1]!, volume: 5 },
        ]),
      ),
    );

    await userEvent.click(screen.getByRole("button", { name: /^Volume\b/ }));

    const rows = within(screen.getByRole("dialog", { name: "Volume" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Which talks rate highest?~15 sDAI"]);
  });

  it("puts the rows in a scroll area with a cue for more below", async () => {
    const members = [member("13"), member("14")];
    render(
      header(
        members,
        totalsOf([
          { detail: members[0]!, volume: 10 },
          { detail: members[1]!, volume: 5 },
        ]),
      ),
    );

    await userEvent.click(screen.getByRole("button", { name: /^Volume\b/ }));

    const dialog = screen.getByRole("dialog", { name: "Volume" });
    expect(within(dialog).getByRole("list").parentElement?.className).toMatch(/\boverflow-y-auto\b/);
    expect(within(dialog).getByTestId("more-below").textContent).toBe("More below");
  });

  it("stays closed, and leaves focus where it is, when the volumes read again after a failed read", async () => {
    const members = [member("13"), member("14")];
    const read = totalsOf([
      { detail: members[0]!, volume: 10 },
      { detail: members[1]!, volume: 5 },
    ]);
    const failed = totalsOf(
      [
        { detail: members[0]!, volume: 10 },
        { detail: members[1]!, volume: 5 },
      ],
      true,
    );
    const { rerender } = render(
      <>
        {header(members, read)}
        <button type="button">Elsewhere</button>
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Volume\b/ }));
    expect(screen.getByRole("dialog", { name: "Volume" })).toBeTruthy();

    rerender(
      <>
        {header(members, failed)}
        <button type="button">Elsewhere</button>
      </>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    act(() => elsewhere.focus());

    rerender(
      <>
        {header(members, read)}
        <button type="button">Elsewhere</button>
      </>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /^Volume\b/ }).getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(elsewhere);
  });
});

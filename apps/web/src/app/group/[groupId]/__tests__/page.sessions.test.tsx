import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { paths } from "@/config/paths";

import Page from "../page";

vi.mock("../_components/GroupPage", () => ({
  GroupPage: ({ groupId }: { groupId: string }) => <p data-testid="group-id">{groupId}</p>,
}));

/** What Next 14.2 passes as `params`: the segment decoded to match the route, then `encodeURIComponent`'d again. */
const segmentOf = (href: string) => encodeURIComponent(decodeURIComponent(href.slice("/group/".length)));

describe("the group route", () => {
  it.each([
    "0xabc-devcon-8",
    "0xabc-devcon 9",
    "0xabc-été",
    "0xabc-50%25 off",
    "0xabc-promo%41",
    "0xabc-ünïcødé/slash",
  ])("opens %s as the group it links to", (groupId) => {
    const href = paths.group.getHref(groupId);
    expect(href.slice("/group/".length)).not.toContain("/");

    render(<Page params={{ groupId: segmentOf(href) }} />);

    expect(screen.getByTestId("group-id").textContent).toBe(groupId);
  });
});

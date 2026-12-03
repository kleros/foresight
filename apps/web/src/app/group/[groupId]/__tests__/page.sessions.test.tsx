import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { paths } from "@/config/paths";

import Page from "../page";

vi.mock("../_components/GroupPage", () => ({
  GroupPage: ({ groupId }: { groupId: string | null }) => <p data-testid="group">{JSON.stringify(groupId)}</p>,
}));

/** What Next 14 hands the page for a request path: the matched segment, percent-encoded once more. */
const segmentFor = (href: string) => encodeURIComponent(decodeURIComponent(href.split("/").at(-1)!));

describe("the group route", () => {
  for (const groupId of ["0xdeployer-devcon-8", "0xdeployer-devcon 9", "0xdeployer-été", "0xdeployer-50%/half"]) {
    it(`reads the group id ${groupId} back from its link`, () => {
      render(<Page params={{ groupId: segmentFor(paths.group.getHref(groupId)) }} />);

      expect(screen.getByTestId("group").textContent).toBe(JSON.stringify(groupId));
    });
  }

  it("names no group for a malformed segment", () => {
    render(<Page params={{ groupId: "%E0%A4%A" }} />);

    expect(screen.getByTestId("group").textContent).toBe("null");
  });
});

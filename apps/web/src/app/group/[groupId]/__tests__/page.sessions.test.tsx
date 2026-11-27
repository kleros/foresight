import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import Page from "../page";

vi.mock("../_components/GroupPage", () => ({
  GroupPage: ({ groupId }: { groupId: string }) => <output>{groupId}</output>,
}));

/** Next 14's app renderer hands a page its dynamic segment re-encoded with encodeURIComponent. */
const asNextPasses = (groupId: string) => ({ params: { groupId: encodeURIComponent(groupId) } });

describe("the group route", () => {
  it.each(["0xdeployer-devcon-8", "deployer-50%25 off", "promo%41", "deployer-évènements 🎉"])(
    "opens group %s under its own id",
    (groupId) => {
      render(<Page {...asNextPasses(groupId)} />);

      expect(screen.getByRole("status").textContent).toBe(groupId);
    },
  );
});

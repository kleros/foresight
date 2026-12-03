import { render, screen } from "@testing-library/react";
import { gnosis } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import type { SessionDetail } from "@/features/sessions/types";

import { GroupAdvanced } from "../GroupAdvanced";

vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: gnosis,
}));

const member = (id: string, question: string) =>
  ({ id, parentMarket: `0x${id.padStart(40, "a")}`, question }) as Pick<
    SessionDetail,
    "id" | "parentMarket" | "question"
  >;

describe("the group page's Advanced links", () => {
  it("links each question to its markets on Seer, named by its question", () => {
    render(
      <GroupAdvanced
        members={[member("13", "Which events, Sun 1 Nov, will be rated?"), member("14", "Which events, Mon 2 Nov?")]}
      />,
    );

    expect(screen.getByRole("link", { name: /Sun 1 Nov/ }).getAttribute("href")).toBe(
      `https://app.seer.pm/markets/100/0x${"13".padStart(40, "a")}`,
    );
    expect(screen.getByRole("link", { name: /Mon 2 Nov/ }).getAttribute("href")).toBe(
      `https://app.seer.pm/markets/100/0x${"14".padStart(40, "a")}`,
    );
  });
});

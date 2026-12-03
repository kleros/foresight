import { render } from "@testing-library/react";
import { gnosis } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { GroupAdvanced } from "../GroupAdvanced";

vi.mock("@/config/chains", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/chains")>()),
  DEFAULT_CHAIN: gnosis,
}));

const member = (id: string, question: string) => ({ id, parentMarket: `0x${id.padStart(40, "a")}` as const, question });

describe("the group page's Advanced line separators", () => {
  it("puts a dot before each question link", () => {
    const { container } = render(<GroupAdvanced members={[member("13", "First?"), member("14", "Second?")]} />);

    expect(container.querySelector("p")?.textContent?.replaceAll("\u2060", "")).toBe(
      "Advanced: trade or add liquidity for the outcome tokens on Seer · First? · Second?",
    );
  });
});

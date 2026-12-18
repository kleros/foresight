import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { shortenAddress } from "@/utils/address";

import { GATEWAY } from "@/testing/fixtures";

import { sessionColumns } from "../../utils/__tests__/fixtures";
import { toSessionSummary, type SessionRow } from "../../utils/toSessionSummary";
import { SessionCard } from "../SessionCard";

vi.mock("@/hooks/useCheckedImage", () => import("@/testing/checkedImage"));

function renderCard(images: Pick<SessionRow, "icon" | "heroImage">) {
  return render(
    <SessionCard
      session={toSessionSummary({ ...sessionColumns, outcomeCount: "3", keyword: "dune", ...images }, GATEWAY)}
    />,
  );
}

describe("SessionCard images", () => {
  it("shows the hero and icon once the image check passes them", () => {
    const { container } = renderCard({ icon: "ipfs://QmIcon", heroImage: "ipfs://QmHero" });

    expect(container.querySelector(".fs-session-card__banner")).toHaveStyle({
      backgroundImage: `url("${GATEWAY}/QmHero")`,
    });
    expect(container.querySelector("img")).toHaveAttribute("src", `${GATEWAY}/QmIcon`);
  });

  it("keeps the gradient and shows the deployer when the check refuses both", () => {
    const { container } = renderCard({ icon: "ipfs://unchecked-icon", heroImage: "ipfs://unchecked-hero" });

    expect(container.querySelector(".fs-session-card__banner")).toHaveStyle({
      backgroundImage: expect.stringContaining("linear-gradient"),
    });
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent(shortenAddress(sessionColumns.deployer));
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GroupShareReview } from "../GroupShareReview";

const WAD = 10n ** 18n;
const LONG =
  "Which of the films screening in the main competition at this year's festival will the audience rate highest once every vote is counted?";

describe("GroupShareReview acceptance", () => {
  it("A7 a share review row's question title may wrap to three lines, not cut to one", () => {
    render(
      <GroupShareReview
        sessions={[
          { sessionId: "6", title: LONG, moved: 1 },
          { sessionId: "7", title: "Documentaries", moved: 2 },
        ]}
        total={2n * WAD}
        shares={[WAD, WAD]}
        collateral={{ symbol: "sDAI", decimals: 18 }}
        onSharesChange={() => {}}
      />,
    );

    const title = screen.getByText(LONG);
    expect(title.textContent).toBe(LONG);
    const classes = (el: HTMLElement | null) => {
      const found: string[] = [];
      for (let node = el; node && node !== document.body; node = node.parentElement) found.push(node.className);
      return found.join(" ");
    };
    expect(title.className).toMatch(/\bline-clamp-3\b/);
    expect(classes(title)).not.toMatch(/\btruncate\b|\bline-clamp-1\b|\bwhitespace-nowrap\b|\btext-nowrap\b/);
  });
});

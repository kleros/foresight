import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GroupShareReview, type GroupShareRow } from "../GroupShareReview";

const WAD = 10n ** 18n;

const review = (sessions: GroupShareRow[], shares: bigint[]) =>
  render(
    <GroupShareReview
      sessions={sessions}
      total={shares.reduce((total, each) => total + each, 0n)}
      shares={shares}
      collateral={{ symbol: "sDAI", decimals: 18 }}
      onSharesChange={() => {}}
    />,
  );

describe("GroupShareReview's words", () => {
  it("counts questions and estimates, as the group card does", () => {
    review(
      [
        { sessionId: "6", title: "Main competition", moved: 1 },
        { sessionId: "7", title: "Documentaries", moved: 2 },
        { sessionId: "8", title: "Debut features", moved: 0 },
      ],
      [WAD, WAD, 0n],
    );

    expect(screen.getByText("2 sDAI over 3 questions")).toBeInTheDocument();
    expect(screen.getByText("1 estimate, 1 sDAI at risk per event")).toBeInTheDocument();
    expect(screen.getByText("2 estimates, 0.5 sDAI at risk per event")).toBeInTheDocument();
    expect(screen.getByText("No estimates here")).toBeInTheDocument();
    expect(screen.queryByText(/moved|sessions/)).toBeNull();
  });

  it("says question for a group of one", () => {
    review([{ sessionId: "6", title: "Main competition", moved: 3 }], [3n * WAD]);

    expect(screen.getByText("3 sDAI over 1 question")).toBeInTheDocument();
  });
});

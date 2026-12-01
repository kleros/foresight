import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GroupPredictDialog, type GroupPredictDialogProps } from "../GroupPredictDialog";

const WAD = 10n ** 18n;
const SDAI = { symbol: "sDAI", decimals: 18 };
const Q1 = "Which talks on stage 1 rate highest?";
const Q2 = "Which talks on stage 2 rate highest?";

const estimate = (market: `0x${string}`, name: string) => ({
  scale: { market, name, color: "#009aff", unit: "%", lowerBound: 0, upperBound: 100 },
  value: 60,
});

function dialog(overrides: Partial<GroupPredictDialogProps> = {}) {
  render(
    <GroupPredictDialog
      onClose={vi.fn()}
      canClose
      sections={[]}
      amount={3n * WAD}
      onAmountChange={vi.fn()}
      token={{ id: "collateral", ...SDAI }}
      funding={null}
      collateral={SDAI}
      isFirstPrediction
      isLocked={false}
      review={{
        rows: [
          { sessionId: "1", title: Q1, moved: 1 },
          { sessionId: "2", title: Q2, moved: 2 },
        ],
        total: 3n * WAD,
        shares: [WAD, 2n * WAD],
        onSharesChange: vi.fn(),
      }}
      steps={[]}
      stopped={false}
      status={null}
      action={{ text: "Predict", isDisabled: false, onPress: vi.fn() }}
      {...overrides}
    />,
  );
}

const following = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("the group predict popup (acceptance)", () => {
  it("A1 lists every estimate in one list, each question's under a label with that question's text", () => {
    dialog({
      sections: [
        { sessionId: "1", title: Q1, estimates: [estimate(`0x${"a".repeat(40)}`, "Keynote")] },
        {
          sessionId: "2",
          title: Q2,
          estimates: [estimate(`0x${"b".repeat(40)}`, "Panel"), estimate(`0x${"c".repeat(40)}`, "Workshop")],
        },
      ],
    });

    const panels = document.querySelectorAll<HTMLElement>('[data-panel="estimates"]');
    expect(panels).toHaveLength(1);
    const panel = within(panels[0]!);
    const order = [Q1, "Keynote", Q2, "Panel", "Workshop"].map((text) => panel.getByText(text));
    for (let i = 1; i < order.length; i++) expect(following(order[i - 1]!, order[i]!)).toBe(true);
  });

  it("A2 Adjust reads Done while adjusting; Escape while adjusting ends adjusting and keeps the popup; Escape otherwise closes", async () => {
    const onClose = vi.fn();
    dialog({ onClose });

    // Done ends adjusting
    await userEvent.click(screen.getByRole("button", { name: "Adjust" }));
    expect(screen.queryByRole("button", { name: "Adjust" })).toBeNull();
    expect(screen.getByLabelText(new RegExp(`${Q1.replace("?", "\\?")} share`))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: "Adjust" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Escape while adjusting ends adjusting, popup stays
    await userEvent.click(screen.getByRole("button", { name: "Adjust" }));
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adjust" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();

    // Escape when not adjusting closes
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});

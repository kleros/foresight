import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GroupPredictDialog, type GroupPredictDialogProps } from "../GroupPredictDialog";

const WAD = 10n ** 18n;
const SDAI = { symbol: "sDAI", decimals: 18 };

function dialog(overrides: Partial<GroupPredictDialogProps> = {}) {
  const onPress = vi.fn();
  render(
    <GroupPredictDialog
      onClose={vi.fn()}
      canClose
      selected={[]}
      amount={3n * WAD}
      onAmountChange={vi.fn()}
      token={{ id: "collateral", ...SDAI }}
      funding={null}
      collateral={SDAI}
      isFirstPrediction
      isLocked={false}
      review={{
        rows: [
          { sessionId: "6", title: "Main competition", moved: 1 },
          { sessionId: "7", title: "Documentaries", moved: 2 },
        ],
        total: 3n * WAD,
        shares: [2n * WAD, WAD],
        onSharesChange: vi.fn(),
      }}
      steps={[]}
      stopped={false}
      status={null}
      action={{ text: "Predict", isDisabled: false, onPress }}
      {...overrides}
    />,
  );
  return onPress;
}

describe("the grouped predict popup", () => {
  it("shows each session's share before signing, and offers xDAI nowhere", () => {
    dialog();
    expect(screen.getByText("Main competition")).toBeInTheDocument();
    expect(screen.getByText("2 sDAI")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adjust" })).toBeInTheDocument();
    expect(screen.queryByText(/xDAI/)).not.toBeInTheDocument();
  });

  it("locks the shares once a run holds them", () => {
    dialog({ isLocked: true });
    expect(screen.queryByRole("button", { name: "Adjust" })).not.toBeInTheDocument();
  });

  it("presses the one action, and lists a sub-run per session by title", async () => {
    const onPress = dialog({
      steps: [{ key: "6", title: "Main competition", subtitle: "2 sDAI · Placed", view: "done" }],
    });
    expect(screen.getByText("2 sDAI · Placed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Predict" }));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("offers Discard beside Resume for a stored run", async () => {
    const discard = vi.fn();
    dialog({
      action: { text: "Resume", isDisabled: false, onPress: vi.fn() },
      secondary: { text: "Discard", isDisabled: false, onPress: discard },
    });
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(discard).toHaveBeenCalledOnce();
  });

  it("greys out Discard where the run would ignore it", () => {
    dialog({
      action: { text: "Try again", isDisabled: false, onPress: vi.fn() },
      secondary: { text: "Discard", isDisabled: true, onPress: vi.fn() },
    });
    expect(screen.getByRole("button", { name: "Discard" })).toBeDisabled();
  });

  it("cannot be closed while a send is open in the wallet", () => {
    dialog({ canClose: false });
    expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();
  });
});

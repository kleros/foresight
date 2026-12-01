import { render, screen, within } from "@testing-library/react";
import { getAddress, type Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import { GroupPredictDialog, type GroupPredictDialogProps } from "@/features/predict/components/GroupPredictDialog";
import type { SessionDetail } from "@/features/sessions/types";
import { groupSession } from "@/features/sessions/utils/__tests__/groupFixtures";

import { groupPicks, shareRows } from "../groupPredict";
import { groupSetupSteps, groupSteps } from "../groupPredictCopy";
import type { MemberRead } from "../MemberEvents";

const WAD = 10n ** 18n;
const SDAI = { symbol: "sDAI", decimals: 18 };
const SDAI_TOKEN = "0xaf204776c7245bF4147c2612BF6e5972Ee483701" as Address;
const WALLET = "0x1234000000000000000000000000000000abcdef";

/** Two parts named alike, each with its own question. */
function detail(id: string, question: string): SessionDetail {
  const base = groupSession(id, 3, { name: "Day 1" });
  return {
    ...base,
    parentMarket: getAddress(`0x${id.padStart(40, "a")}`),
    deployer: "0x0000000000000000000000000000000000000001",
    description: null,
    iconUri: null,
    heroUri: null,
    question,
    itemName: "talk",
    itemNamePlural: "talks",
    metadataResolved: true,
    deployedChildCount: 3,
    setupComplete: true,
    collateralToken: SDAI_TOKEN,
    collateralSymbol: "sDAI",
    collateralDecimals: 18,
    invalidToken: null,
    blocks: [],
  };
}

const read = (session: SessionDetail): MemberRead => ({
  detail: session,
  failed: false,
  status: "trading",
  chart: [],
  chartFailed: false,
  figures: undefined,
  marketEstimates: Object.fromEntries(session.options.map((option) => [option.market.toLowerCase(), 50])),
  marketUnknown: false,
  hasLiquidity: true,
  parentInvalid: false,
});

function dialog(overrides: Partial<GroupPredictDialogProps> = {}) {
  render(
    <GroupPredictDialog
      onClose={vi.fn()}
      canClose
      sections={[]}
      amount={5n * WAD}
      onAmountChange={vi.fn()}
      token={{ id: "collateral", ...SDAI }}
      funding={null}
      collateral={SDAI}
      isFirstPrediction
      isLocked={false}
      steps={[]}
      stopped={false}
      status={null}
      action={{ text: "Predict", isDisabled: false, onPress: vi.fn() }}
      {...overrides}
    />,
  );
}

const following = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("the group predict popup's rows and labels (acceptance)", () => {
  it("A3 opens the timeline with Trade wallet and Add funds rows, then one row per question with a share, before a run", () => {
    const deployed = groupSetupSteps({
      progress: null,
      wallet: { address: WALLET, deployed: true },
      adding: "3 credits + 5 sDAI",
    });
    expect(deployed).toHaveLength(2);
    expect(deployed[0]).toMatchObject({ title: "Trade wallet", subtitle: "0x1234...cdef" });
    expect(deployed[1]).toMatchObject({ title: "Add funds", subtitle: "3 credits + 5 sDAI" });

    const notDeployed = groupSetupSteps({
      progress: null,
      wallet: { address: WALLET, deployed: false },
      adding: "3 credits + 5 sDAI",
    });
    expect(notDeployed[0]!.title).toBe("Create a trade wallet");
    expect(notDeployed[1]).toMatchObject({ title: "Add funds", subtitle: "3 credits + 5 sDAI" });

    const titles: Record<string, string> = { "1": "Question one?", "2": "Question two?", "3": "Question three?" };
    const sessions = groupSteps({
      progress: null,
      titleOf: (id) => titles[id]!,
      collateral: SDAI,
      planned: [
        { sessionId: "1", share: 3n * WAD },
        { sessionId: "2", share: 0n },
        { sessionId: "3", share: 2n * WAD },
      ],
    });
    expect(sessions.map((step) => [step.title, step.subtitle])).toEqual([
      ["Question one?", "3 sDAI"],
      ["Question three?", "2 sDAI"],
    ]);

    dialog({ steps: [...deployed, ...sessions] });
    const order = ["Trade wallet", "3 credits + 5 sDAI", "Question one?", "Question three?"].map((text) =>
      screen.getByText(text),
    );
    for (let i = 1; i < order.length; i++) expect(following(order[i - 1]!, order[i]!)).toBe(true);
    expect(screen.queryByText("Question two?")).toBeNull();
  });

  it("A5 labels each question by its own text in estimates, shares and steps, so two parts named alike read apart", () => {
    const [a, b] = [detail("6", "Which morning talks rate highest?"), detail("7", "Which evening talks rate highest?")];
    expect(a.name).toBe(b.name);
    const estimates = {
      [a.parentMarket.toLowerCase()]: { [a.options[0]!.market.toLowerCase()]: 70 },
      [b.parentMarket.toLowerCase()]: { [b.options[1]!.market.toLowerCase()]: 20 },
    };
    const picks = groupPicks([read(a), read(b)], estimates)!;
    const rows = shareRows(picks);
    expect(rows.map((row) => row.title)).toEqual([a.question, b.question]);

    // the popup shows those labels where the caller passes them: estimates, shares and steps
    const estimate = (market: `0x${string}`, name: string) => ({
      scale: { market, name, color: "#009aff", unit: "%", lowerBound: 0, upperBound: 100 },
      value: 60,
    });
    dialog({
      sections: [
        { sessionId: "6", title: a.question, estimates: [estimate(`0x${"a".repeat(40)}`, "Opening")] },
        { sessionId: "7", title: b.question, estimates: [estimate(`0x${"b".repeat(40)}`, "Closing")] },
      ],
      review: { rows, total: 5n * WAD, shares: [3n * WAD, 2n * WAD], onSharesChange: vi.fn() },
      steps: groupSteps({
        progress: null,
        titleOf: (id) => (id === "6" ? a.question : b.question),
        collateral: SDAI,
        planned: [
          { sessionId: "6", share: 3n * WAD },
          { sessionId: "7", share: 2n * WAD },
        ],
      }),
    });
    const panel = within(document.querySelector<HTMLElement>('[data-panel="estimates"]')!);
    for (const question of [a.question, b.question]) {
      expect(panel.getByText(question)).toBeInTheDocument();
      // estimates label, share row and step row
      expect(screen.getAllByText(question).length).toBeGreaterThanOrEqual(3);
    }
    expect(screen.queryByText("Day 1")).toBeNull();
  });

  it("A6 (seam only) shows the per-question Details node beneath the shares", () => {
    const rows = [
      { sessionId: "6", title: "Which morning talks rate highest?", moved: 1 },
      { sessionId: "7", title: "Which evening talks rate highest?", moved: 1 },
    ];
    dialog({
      review: { rows, total: 5n * WAD, shares: [3n * WAD, 2n * WAD], onSharesChange: vi.fn() },
      details: <p>Per-question details</p>,
    });
    const share = screen.getByText(rows[1]!.title);
    expect(following(share, screen.getByText("Per-question details"))).toBe(true);
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { downloadTextFile } from "@/utils/download";

import type { OptionScale } from "@/types/optionScale";

import { useEstimateStore } from "../../stores/estimateStore";
import { GroupEstimateCsv, type GroupCsvQuestion } from "../GroupEstimateCsv";

vi.mock("@/utils/toast", () => ({ successToast: vi.fn() }));
vi.mock("@/utils/download", () => ({ downloadTextFile: vi.fn() }));

const scale = (market: string, name: string): OptionScale => ({
  market: market as OptionScale["market"],
  name,
  color: "#009aff",
  unit: "%",
  lowerBound: 0,
  upperBound: 100,
});

const questions: GroupCsvQuestion[] = ["0xp1", "0xp2"].map((parentMarket, index) => ({
  parentMarket,
  question: "Who wins?",
  scales: [scale(`0xa${index + 1}`, "Alice")],
  marketEstimates: { [`0xa${index + 1}`]: 50 },
}));

beforeEach(() => {
  vi.mocked(downloadTextFile).mockReset();
  useEstimateStore.setState({ estimates: {} });
});

describe("the group estimate CSV where two questions share their text", () => {
  it("loads its own export back onto each question", async () => {
    const exported = { "0xp1": { "0xa1": 10 }, "0xp2": { "0xa2": 90 } };
    useEstimateStore.setState({ estimates: exported });
    render(<GroupEstimateCsv questions={questions} noun="events" />);

    await userEvent.click(screen.getByRole("button", { name: "Export estimates" }));
    const csv = vi.mocked(downloadTextFile).mock.calls[0]![1];
    useEstimateStore.setState({ estimates: {} });
    await userEvent.click(screen.getByRole("button", { name: "Upload estimates (CSV)" }));
    await userEvent.upload(
      document.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File([csv], "e.csv", { type: "text/csv" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Load estimates" }));

    expect(useEstimateStore.getState().estimates).toEqual(exported);
  });
});

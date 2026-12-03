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

const questions: GroupCsvQuestion[] = ["0xp1", "0xp2", "0xp3"].map((parentMarket, index) => ({
  parentMarket,
  question: "Who wins?",
  scales: [scale(`0xa${index + 1}`, "Alice")],
  marketEstimates: { [`0xa${index + 1}`]: 50 },
}));
const [first, second, third] = questions as [GroupCsvQuestion, GroupCsvQuestion, GroupCsvQuestion];

async function exportThenLoad(exportedWith: GroupCsvQuestion[], loadedWith: GroupCsvQuestion[]) {
  const { unmount } = render(<GroupEstimateCsv questions={exportedWith} noun="events" />);
  await userEvent.click(screen.getByRole("button", { name: "Export estimates" }));
  const csv = vi.mocked(downloadTextFile).mock.calls[0]![1];
  unmount();
  useEstimateStore.setState({ estimates: {} });
  render(<GroupEstimateCsv questions={loadedWith} noun="events" />);
  await userEvent.click(screen.getByRole("button", { name: "Upload estimates (CSV)" }));
  await userEvent.upload(
    document.querySelector<HTMLInputElement>('input[type="file"]')!,
    new File([csv], "e.csv", { type: "text/csv" }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Load estimates" }));
}

beforeEach(() => {
  vi.mocked(downloadTextFile).mockReset();
  useEstimateStore.setState({ estimates: {} });
});

describe("the group estimate CSV where two questions share their text", () => {
  it("loads its own export back onto each question", async () => {
    const exported = { "0xp1": { "0xa1": 10 }, "0xp3": { "0xa3": 90 } };
    useEstimateStore.setState({ estimates: exported });
    await exportThenLoad([first, third], [first, third]);

    expect(useEstimateStore.getState().estimates).toEqual(exported);
  });

  it("loads an export onto the questions it came from after a member between them is read", async () => {
    const exported = { "0xp1": { "0xa1": 10 }, "0xp3": { "0xa3": 90 } };
    useEstimateStore.setState({ estimates: exported });
    await exportThenLoad([first, third], [first, second, third]);

    expect(useEstimateStore.getState().estimates).toEqual(exported);
  });

  it("refuses an export with a row for a question that is no longer read, and loads nothing", async () => {
    useEstimateStore.setState({ estimates: { "0xp1": { "0xa1": 10 }, "0xp2": { "0xa2": 90 } } });
    await exportThenLoad([first, second, third], [second, third]);

    expect(screen.getByText(/market 0xp1 .* is not a question on this page/)).toBeInTheDocument();
    expect(useEstimateStore.getState().estimates).toEqual({});
  });

  it("lets a refusal that names a market address wrap inside the dialog", async () => {
    useEstimateStore.setState({ estimates: { "0xp1": { "0xa1": 10 }, "0xp2": { "0xa2": 90 } } });
    await exportThenLoad([first, second, third], [second, third]);

    const refusal = screen.getByText(/market 0xp1 .* is not a question on this page/);
    expect(refusal.tagName).toBe("SMALL");
    expect(refusal.closest('[class*="[&_small]:[overflow-wrap:anywhere]"]')).not.toBeNull();
  });
});

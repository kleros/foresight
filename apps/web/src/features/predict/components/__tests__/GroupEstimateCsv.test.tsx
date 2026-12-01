import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OptionScale } from "@/types/optionScale";

import { useEstimateStore } from "../../stores/estimateStore";
import { GroupEstimateCsv, type GroupCsvQuestion } from "../GroupEstimateCsv";

vi.mock("@/utils/toast", () => ({ successToast: vi.fn() }));

const scale = (market: string, name: string): OptionScale => ({
  market: market as OptionScale["market"],
  name,
  color: "#009aff",
  unit: "%",
  lowerBound: 0,
  upperBound: 100,
});

const questions: GroupCsvQuestion[] = [
  {
    parentMarket: "0xp1",
    question: "First question",
    scales: [scale("0xa1", "Alpha")],
    marketEstimates: { "0xa1": 50 },
  },
  {
    parentMarket: "0xp2",
    question: "Second question",
    scales: [scale("0xb1", "Beta")],
    marketEstimates: { "0xb1": 50 },
  },
];

beforeEach(() => {
  useEstimateStore.setState({ estimates: {} });
});

describe("the group estimate CSV actions", () => {
  it("loads a file's rows into each question's estimates", async () => {
    render(<GroupEstimateCsv questions={questions} noun="events" />);
    await userEvent.click(screen.getByRole("button", { name: "Upload estimates (CSV)" }));
    const file = new File(["question,name,estimate\nFirst question,Alpha,70\nSecond question,Beta,20"], "e.csv", {
      type: "text/csv",
    });
    await userEvent.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, file);
    await userEvent.click(screen.getByRole("button", { name: "Load estimates" }));

    expect(useEstimateStore.getState().estimates).toEqual({ "0xp1": { "0xa1": 70 }, "0xp2": { "0xb1": 20 } });
  });

  it("resets every question's estimates", async () => {
    useEstimateStore.setState({ estimates: { "0xp1": { "0xa1": 70 }, "0xp2": { "0xb1": 20 } } });
    render(<GroupEstimateCsv questions={questions} noun="events" />);

    await userEvent.click(screen.getByRole("button", { name: "Reset estimates" }));

    expect(useEstimateStore.getState().estimates).toEqual({});
  });
});

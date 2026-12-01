import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { downloadTextFile } from "@/utils/download";

import type { OptionScale } from "@/types/optionScale";

import { useEstimateStore } from "../../stores/estimateStore";
import { GroupEstimateCsv, type GroupCsvQuestion } from "../GroupEstimateCsv";

vi.mock("@/utils/download", () => ({ downloadTextFile: vi.fn() }));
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
    question: "Q1",
    scales: [scale("0xa1", "Event A"), scale("0xa2", "Event C")],
    marketEstimates: { "0xa1": 50, "0xa2": 50 },
  },
  {
    parentMarket: "0xp2",
    question: "Q2",
    scales: [scale("0xb1", "Event B")],
    marketEstimates: { "0xb1": 50 },
  },
];

const csvFile = (text: string) => new File([text], "estimates.csv", { type: "text/csv" });
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const cells = (line: string) => line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));

async function upload(text: string) {
  await userEvent.click(screen.getByRole("button", { name: "Upload estimates (CSV)" }));
  await userEvent.upload(fileInput(), csvFile(text));
  await userEvent.click(screen.getByRole("button", { name: "Load estimates" }));
}

beforeEach(() => {
  useEstimateStore.setState({ estimates: {} });
  vi.mocked(downloadTextFile).mockReset();
});

describe("the group page's estimate CSV", () => {
  it("A2 exports every question's events with a question column, imports by question, reports unknown rows, and resets every question", async () => {
    useEstimateStore.setState({ estimates: { "0xp1": { "0xa1": 65 } } });
    const { unmount } = render(<GroupEstimateCsv questions={questions} noun="events" />);

    // export: one row per event of every question, each naming its question
    await userEvent.click(screen.getByRole("button", { name: "Upload estimates (CSV)" }));
    await userEvent.click(screen.getByRole("button", { name: "Download CSV template" }));
    expect(downloadTextFile).toHaveBeenCalledTimes(1);
    const text = vi.mocked(downloadTextFile).mock.calls[0]![1].replace(/^\uFEFF/, "");
    const [header, ...rows] = text.split(/\r?\n/).filter((line) => line.length > 0);
    const columns = cells(header!).map((cell) => cell.toLowerCase());
    expect(columns).toContain("question");
    expect(columns).toContain("name");
    expect(columns).toContain("estimate");
    const at = (row: string, column: string) => cells(row)[columns.indexOf(column)];
    expect(rows.map((row) => [at(row, "question"), at(row, "name")])).toEqual([
      ["Q1", "Event A"],
      ["Q1", "Event C"],
      ["Q2", "Event B"],
    ]);
    expect(at(rows[0]!, "estimate")).toBe("65");
    unmount();

    // import: (Q1, Event A, 60) and (Q2, Event B, 30) set both questions' estimates
    useEstimateStore.setState({ estimates: {} });
    const second = render(<GroupEstimateCsv questions={questions} noun="events" />);
    await upload("question,name,estimate\nQ1,Event A,60\nQ2,Event B,30");
    expect(useEstimateStore.getState().estimates).toEqual({ "0xp1": { "0xa1": 60 }, "0xp2": { "0xb1": 30 } });
    second.unmount();

    // an unknown question is reported, not applied
    useEstimateStore.setState({ estimates: {} });
    const third = render(<GroupEstimateCsv questions={questions} noun="events" />);
    await upload("question,name,estimate\nQ1,Event A,60\nQ9,Event B,30");
    expect(screen.getByText(/Q9/)).toBeInTheDocument();
    const afterQuestion = useEstimateStore.getState().estimates;
    expect(afterQuestion["0xp2"]?.["0xb1"]).toBeUndefined();
    expect(Object.values(afterQuestion).flatMap((each) => Object.values(each))).not.toContain(30);
    third.unmount();

    // an unknown event is reported, not applied
    useEstimateStore.setState({ estimates: {} });
    const fourth = render(<GroupEstimateCsv questions={questions} noun="events" />);
    await upload("question,name,estimate\nQ2,Event B,30\nQ1,Event Z,45");
    expect(screen.getByText(/Event Z/)).toBeInTheDocument();
    expect(Object.values(useEstimateStore.getState().estimates).flatMap((each) => Object.values(each))).not.toContain(
      45,
    );
    fourth.unmount();

    // reset clears every question's estimates
    useEstimateStore.setState({ estimates: { "0xp1": { "0xa1": 60 }, "0xp2": { "0xb1": 30 } } });
    render(<GroupEstimateCsv questions={questions} noun="events" />);
    await userEvent.click(screen.getByRole("button", { name: "Reset estimates" }));
    expect(useEstimateStore.getState().estimates["0xp1"] ?? {}).toEqual({});
    expect(useEstimateStore.getState().estimates["0xp2"] ?? {}).toEqual({});
  });
});

import { describe, expect, it } from "vitest";

import type { OptionScale } from "@/types/optionScale";

import {
  csvQuestionLabels,
  groupCsvRows,
  parseGroupEstimateCsv,
  serializeGroupEstimateCsv,
  type CsvQuestion,
} from "../estimateCsv";

const scale = (market: string, name: string): OptionScale => ({
  market: market as OptionScale["market"],
  name,
  color: "#009aff",
  unit: "%",
  lowerBound: 0,
  upperBound: 100,
});

const twins: CsvQuestion[] = [
  { parentMarket: "0xp1", question: "Who wins?", scales: [scale("0xa1", "Alice"), scale("0xb1", "Bob")] },
  { parentMarket: "0xp2", question: "who wins? ", scales: [scale("0xa2", "Alice"), scale("0xb2", "Bob")] },
];

const routed = (parsed: ReturnType<typeof parseGroupEstimateCsv>) =>
  parsed.map(({ parentMarket, scale: { market }, value }) => [parentMarket, market, value]);

describe("the group estimate CSV where two questions share their text", () => {
  it("exports each question under its own cell and imports every row back to its own question", () => {
    const estimates: Record<string, number> = { "0xa1": 10, "0xb1": 20, "0xa2": 90, "0xb2": 80 };
    const csv = serializeGroupEstimateCsv(
      groupCsvRows(twins, (question) =>
        question.scales.map((each) => ({ name: each.name, estimate: estimates[each.market]! })),
      ),
    );

    expect(routed(parseGroupEstimateCsv(csv, twins))).toEqual([
      ["0xp1", "0xa1", 10],
      ["0xp1", "0xb1", 20],
      ["0xp2", "0xa2", 90],
      ["0xp2", "0xb2", 80],
    ]);
  });

  it("refuses a row naming the shared text, and names the cells that tell the questions apart", () => {
    expect(() => parseGroupEstimateCsv("question,name,estimate\nWho wins?,Alice,10", twins)).toThrow(
      'Row 2: 2 questions read "Who wins?"; write it as "Who wins? (1)" or "who wins? (2)".',
    );
  });

  it("numbers past a label another question's text already reads", () => {
    const questions = [...twins, { parentMarket: "0xp3", question: "Who wins? (1)", scales: [scale("0xc1", "Carol")] }];

    expect(csvQuestionLabels(questions)).toEqual(["Who wins? (2)", "who wins? (3)", "Who wins? (1)"]);
    expect(
      routed(
        parseGroupEstimateCsv(
          "question,name,estimate\nWho wins? (1),Carol,5\nWho wins? (2),Alice,6\nwho wins? (3),Alice,7",
          questions,
        ),
      ),
    ).toEqual([
      ["0xp3", "0xc1", 5],
      ["0xp1", "0xa1", 6],
      ["0xp2", "0xa2", 7],
    ]);
  });

  it("leaves a question no other shares under its own text", () => {
    expect(csvQuestionLabels([{ question: " Who wins? " }, { question: "Who loses?" }])).toEqual([
      " Who wins? ",
      "Who loses?",
    ]);
  });
});

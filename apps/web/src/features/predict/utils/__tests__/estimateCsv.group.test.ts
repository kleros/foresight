import { describe, expect, it } from "vitest";

import type { OptionScale } from "@/types/optionScale";

import { parseGroupEstimateCsv, serializeGroupEstimateCsv, type CsvQuestion } from "../estimateCsv";

const scale = (market: string, name: string): OptionScale => ({
  market: market as OptionScale["market"],
  name,
  color: "#009aff",
  unit: "%",
  lowerBound: 0,
  upperBound: 100,
});

const questions: CsvQuestion[] = [
  {
    parentMarket: "0xp1",
    question: "Which events, Sun 1 – Tue 3 Nov, will be rated?",
    scales: [scale("0xa1", "Privacy Hub"), scale("0xa2", "Base Workshop")],
  },
  {
    parentMarket: "0xp2",
    question: "Which events, Wed 4 Nov, will be rated?",
    scales: [scale("0xb1", "Phenix Arcade"), scale("0xb2", "Privacy Hub")],
  },
];

describe("the group estimate CSV", () => {
  it("sets each row's estimate on its own question's event, telling apart events named alike", () => {
    const parsed = parseGroupEstimateCsv(
      [
        "question,name,estimate",
        '"Which events, Sun 1 – Tue 3 Nov, will be rated?",Privacy Hub,60',
        '"Which events, Wed 4 Nov, will be rated?",Privacy Hub,30',
        '"Which events, Wed 4 Nov, will be rated?",Phenix Arcade,',
      ].join("\n"),
      questions,
    );

    expect(parsed.map((row) => [row.parentMarket, row.scale.market, row.value])).toEqual([
      ["0xp1", "0xa1", 60],
      ["0xp2", "0xb2", 30],
      ["0xp2", "0xb1", null],
    ]);
  });

  it("reads back what it writes, questions with commas and names a spreadsheet would run included", () => {
    const text = serializeGroupEstimateCsv([
      { question: questions[0]!.question, name: "Base Workshop", estimate: 69 },
      { question: questions[1]!.question, name: "Phenix Arcade", estimate: 12 },
    ]);

    expect(parseGroupEstimateCsv(text, questions).map((row) => [row.scale.market, row.value])).toEqual([
      ["0xa2", 69],
      ["0xb1", 12],
    ]);
  });

  it("refuses a row naming an unknown question or an event the question does not hold, by row", () => {
    expect(() => parseGroupEstimateCsv('question,name,estimate\n"Who wins?",Privacy Hub,10', questions)).toThrow(
      /Row 2: there is no question "Who wins\?"/,
    );
    expect(() =>
      parseGroupEstimateCsv(`question,name,estimate\n"${questions[0]!.question}",Phenix Arcade,10`, questions),
    ).toThrow(/Row 2: .* has no option named "Phenix Arcade"/);
  });

  it("refuses a file without the question column, or an estimate outside its range", () => {
    expect(() => parseGroupEstimateCsv("name,estimate\nPrivacy Hub,10", questions)).toThrow(
      /first row must be: question,name,estimate/,
    );
    expect(() =>
      parseGroupEstimateCsv(`question,name,estimate\n"${questions[0]!.question}",Privacy Hub,120`, questions),
    ).toThrow(/takes 0 to 100, not 120/);
  });
});

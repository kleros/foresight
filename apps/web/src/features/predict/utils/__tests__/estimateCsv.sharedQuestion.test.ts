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
      'Row 2: 2 questions read "Who wins?"; write it as "Who wins? (0xp1)" or "who wins? (0xp2)".',
    );
  });

  it("routes a row by the parent market its cell names, and refuses a market that is not on the page", () => {
    const questions = [
      ...twins,
      { parentMarket: "0xp3", question: "Who wins? (0xp1)", scales: [scale("0xc1", "Carol")] },
    ];

    expect(csvQuestionLabels(questions)).toEqual(["Who wins? (0xp1) (0xp1)", "who wins? (0xp2)", "Who wins? (0xp1)"]);
    expect(
      routed(
        parseGroupEstimateCsv("question,name,estimate\nWho wins? (0xP2),Alice,6\nWHO WINS? (0xp1),Carol,5", questions),
      ),
    ).toEqual([
      ["0xp2", "0xa2", 6],
      ["0xp3", "0xc1", 5],
    ]);
    expect(() => parseGroupEstimateCsv("question,name,estimate\nWho wins? (0xp9),Alice,6", twins)).toThrow(
      'Row 2: market 0xp9 in "Who wins? (0xp9)" is not a question on this page.',
    );
  });

  it("leaves a question no other shares under its own text", () => {
    expect(
      csvQuestionLabels([
        { question: " Who wins? ", parentMarket: "0xp1" },
        { question: "Who loses?", parentMarket: "0xp2" },
      ]),
    ).toEqual([" Who wins? ", "Who loses?"]);
  });
});

describe("the group estimate CSV where a generated cell reads as another question's text", () => {
  const A = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const B = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const C = "0xcccccccccccccccccccccccccccccccccccccccc";
  const questionsNaming = (names: [string, string, string]): CsvQuestion[] => [
    { parentMarket: A, question: "Q", scales: [scale("0xa1", names[0])] },
    { parentMarket: B, question: "Q", scales: [scale("0xb1", names[1])] },
    { parentMarket: C, question: `Q (${A})`, scales: [scale("0xc1", names[2])] },
  ];
  const roundTrip = (questions: CsvQuestion[]) => {
    const estimates: Record<string, number> = { "0xa1": 10, "0xb1": 20, "0xc1": 30 };
    const csv = serializeGroupEstimateCsv(
      groupCsvRows(questions, (question) =>
        question.scales.map((each) => ({ name: each.name, estimate: estimates[each.market]! })),
      ),
    );
    return routed(parseGroupEstimateCsv(csv, questions));
  };

  it.each<[string, [string, string, string]]>([
    ["the same option names", ["Alice", "Alice", "Alice"]],
    ["different option names", ["Alice", "Bob", "Carol"]],
  ])("imports every exported row back to its own question, with %s", (_, names) => {
    expect(roundTrip(questionsNaming(names))).toEqual([
      [A, "0xa1", 10],
      [B, "0xb1", 20],
      [C, "0xc1", 30],
    ]);
  });

  it("keeps the plain text of the question whose text is unique", () => {
    expect(csvQuestionLabels(questionsNaming(["Alice", "Alice", "Alice"]))[2]).toBe(`Q (${A})`);
  });
});

describe("the group estimate CSV where a cell needs a second market to stand apart", () => {
  const [A, B, C, D] = [1, 2, 3, 4].map((n) => `0x${String(n).padStart(40, "0")}`) as [string, string, string, string];
  const roundTrip = (texts: string[]) => {
    const questions: CsvQuestion[] = texts.map((question, index) => ({
      parentMarket: [A, B, C, D][index]!,
      question,
      scales: [scale(`0x${"abcd"[index]}1`, "Alice")],
    }));
    const csv = serializeGroupEstimateCsv(
      groupCsvRows(questions, (question) => question.scales.map((each) => ({ name: each.name, estimate: 10 }))),
    );
    return routed(parseGroupEstimateCsv(csv, questions));
  };
  const own = [
    [A, "0xa1", 10],
    [B, "0xb1", 10],
    [C, "0xc1", 10],
    [D, "0xd1", 10],
  ];

  it("imports every exported row back to its own question when the first suffix is also taken", () => {
    expect(roundTrip(["Q", "Q", `Q (${A})`, `Q (${A}) (${A})`])).toEqual(own);
  });

  it("keeps a cell apart from a question whose text is that cell as the download escapes it", () => {
    expect(roundTrip(["=Q", "=Q", `=Q (${A})`, `'=Q (${A}) (${A})`])).toEqual(own);
    expect(roundTrip(["=Q", "=Q", `'=Q (${A})`])).toEqual(own.slice(0, 3));
  });
});

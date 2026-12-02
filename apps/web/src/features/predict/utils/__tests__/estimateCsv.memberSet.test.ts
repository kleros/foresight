import { describe, expect, it } from "vitest";

import type { OptionScale } from "@/types/optionScale";

import { groupCsvRows, parseGroupEstimateCsv, serializeGroupEstimateCsv, type CsvQuestion } from "../estimateCsv";

const scale = (market: string): OptionScale => ({
  market: market as OptionScale["market"],
  name: "Yes",
  color: "#009aff",
  unit: "%",
  lowerBound: 0,
  upperBound: 100,
});
const question = (parentMarket: string, market: string): CsvQuestion => ({
  parentMarket,
  question: "Will X happen?",
  scales: [scale(market)],
});
const A = question("0xpA", "0xa");
const B = question("0xpB", "0xb");
const C = question("0xpC", "0xc");
const estimates: Record<string, number> = { "0xa": 10, "0xb": 90, "0xc": 70 };
const valueOf: Record<string, number> = { "0xpA": 10, "0xpB": 90, "0xpC": 70 };

const exported = (questions: CsvQuestion[], unset: CsvQuestion[] = []) =>
  serializeGroupEstimateCsv(
    groupCsvRows(questions, (each) =>
      unset.includes(each) ? [] : each.scales.map((one) => ({ name: one.name, estimate: estimates[one.market]! })),
    ),
  );
const routed = (parsed: ReturnType<typeof parseGroupEstimateCsv>) =>
  parsed.map(({ parentMarket, value }) => [parentMarket, value]);

const subsets = [[A], [B], [C], [A, B], [A, C], [B, C], [A, B, C]];

describe("a group estimate CSV loaded with other members read than when it was exported", () => {
  it("loads an export onto the questions it came from after a member between them is read", () => {
    expect(routed(parseGroupEstimateCsv(exported([A, C]), [A, B, C]))).toEqual([
      ["0xpA", 10],
      ["0xpC", 70],
    ]);
  });

  it("refuses a row for a question no longer read instead of moving its estimate to another", () => {
    expect(() => parseGroupEstimateCsv(exported([A, B, C], [C]), [B, C])).toThrow(
      'Row 2: market 0xpa in "Will X happen? (0xpA)" is not a question on this page.',
    );
  });

  it("puts every estimate on its own question or refuses a file exported with two or more of them read", () => {
    for (const exportedWith of subsets.filter((each) => each.length > 1)) {
      for (const importedWith of subsets) {
        const csv = exported(exportedWith);
        const covered = exportedWith.every((each) => importedWith.includes(each));
        let rows: (string | number | null)[][];
        try {
          rows = routed(parseGroupEstimateCsv(csv, importedWith));
        } catch {
          expect(covered).toBe(false);
          continue;
        }
        expect(rows).toEqual(exportedWith.map((each) => [each.parentMarket, valueOf[each.parentMarket]]));
      }
    }
  });
});

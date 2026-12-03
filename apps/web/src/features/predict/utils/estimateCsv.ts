import type { OptionScale } from "@/types/optionScale";

import { estimateStep, snapEstimate } from "./estimates";

export const CSV_COLUMNS = ["name", "estimate"] as const;

/** RFC 4180 rows: quoted fields may hold commas, newlines and doubled quotes. */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/** Spreadsheets run a cell starting with one of these as a formula; a leading apostrophe makes it text. */
const FORMULA_START = /^[=+\-@\t\r]/;

const quote = (cell: string) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
// a name that already starts with an apostrophe gets one more, so the one the upload strips is always this one
const escaped = (cell: string) => (FORMULA_START.test(cell) || cell.startsWith("'") ? `'${cell}` : cell);
const asText = (cell: string) => quote(escaped(cell));

/** Excel reads a CSV without a byte-order mark as the system's ANSI code page; `trim()` drops it on upload. */
const UTF8_BOM = "\uFEFF";

/** A null estimate is written as an empty cell, which the upload leaves alone. */
export function serializeEstimateCsv(rows: { name: string; estimate: number | null }[]): string {
  return (
    UTF8_BOM + [CSV_COLUMNS.join(","), ...rows.map((row) => `${asText(row.name)},${row.estimate ?? ""}`)].join("\n")
  );
}

interface ParsedEstimate {
  scale: OptionScale;
  /** Null for a row whose estimate cell is empty, which leaves that option's estimate as it is. */
  value: number | null;
}

/**
 * Rows are matched to options by name, and every row must land on an option, inside its scale
 * and on its grid. Throws with the offending row rather than rounding or dropping anything quietly.
 */
export function parseEstimateCsv(text: string, scales: OptionScale[]): ParsedEstimate[] {
  const [header, ...rows] = parseCsvRows(text);
  const columns = header?.map((cell) => cell.trim().toLowerCase()) ?? [];
  const nameAt = columns.indexOf(CSV_COLUMNS[0]);
  const estimateAt = columns.indexOf(CSV_COLUMNS[1]);
  if (columns.length !== 2 || nameAt === -1 || estimateAt === -1) {
    throw new Error(`The first row must be: ${CSV_COLUMNS.join(",")}`);
  }
  if (rows.length === 0) throw new Error("No rows under the header.");

  const byName = new Map(scales.map((scale) => [scale.name.trim().toLowerCase(), scale]));
  const parsed = new Map<string, ParsedEstimate>();

  rows.forEach((cells, index) => {
    const line = index + 2;
    // a row cut short, or a quote left open to the end of the file, has fewer cells than the header
    if (cells.length !== columns.length) {
      throw new Error(
        `Row ${line} has ${cells.length} ${cells.length === 1 ? "cell" : "cells"}; it needs ${columns.length}.`,
      );
    }
    const name = (cells[nameAt] ?? "").trim();
    const raw = (cells[estimateAt] ?? "").trim();
    if (!name) throw new Error(`Row ${line}: the name is missing.`);

    const key = name.toLowerCase();
    // the download puts one apostrophe before a name that would run as a formula or starts with one
    const scale = (key.startsWith("'") ? byName.get(key.slice(1).trim()) : undefined) ?? byName.get(key);
    if (!scale) throw new Error(`Row ${line}: there is no option named "${name}".`);
    parsed.set(scale.market.toLowerCase(), { scale, value: estimateCell(scale, raw, line) });
  });

  return [...parsed.values()];
}

/** An empty cell is null; anything else must be a number inside the scale and on its grid. */
function estimateCell(scale: OptionScale, raw: string, line: number): number | null {
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Row ${line}: "${raw}" is not a number.`);
  if (value < scale.lowerBound || value > scale.upperBound) {
    throw new Error(`Row ${line}: ${scale.name} takes ${scale.lowerBound} to ${scale.upperBound}, not ${raw}.`);
  }
  if (snapEstimate(value, scale) !== value) {
    throw new Error(`Row ${line}: ${scale.name} moves in steps of ${estimateStep(scale)}, so ${raw} is not allowed.`);
  }
  return value;
}

/** A name or question cell as typed, less the apostrophe the download puts before one a spreadsheet would run. */
const cellKey = (cell: string) => {
  const key = cell.trim().toLowerCase();
  return key.startsWith("'") ? [key.slice(1).trim(), key] : [key];
};

export const GROUP_CSV_COLUMNS = ["question", "name", "estimate"] as const;

/** One question of a group, as its CSV rows name it. */
export interface CsvQuestion {
  parentMarket: string;
  question: string;
  scales: OptionScale[];
}

const questionKey = (text: string) => text.trim().toLowerCase();

/** The parent market a question cell names after its text, as `parseGroupEstimateCsv` reads a lowercased cell. */
const MARKET_SUFFIX = /\s\((0x\w+)\)$/;

/**
 * Each question's CSV cell: its text, or where several questions share that text, the text and its parent market,
 * repeated until no question's text or other cell reads the same.
 */
export function csvQuestionLabels(questions: readonly { question: string; parentMarket: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const { question } of questions) counts.set(questionKey(question), (counts.get(questionKey(question)) ?? 0) + 1);
  const taken = new Set(counts.keys());
  const keysOf = (label: string) => cellKey(escaped(label));
  return questions.map(({ question, parentMarket }) => {
    if (counts.get(questionKey(question)) === 1) return question;
    let label = `${question.trim()} (${parentMarket})`;
    while (keysOf(label).some((key) => taken.has(key))) label = `${label} (${parentMarket})`;
    for (const key of keysOf(label)) taken.add(key);
    return label;
  });
}

/** Each question's rows under the question cell `parseGroupEstimateCsv` reads back to that question. */
export function groupCsvRows<Q extends { question: string; parentMarket: string }>(
  questions: readonly Q[],
  rowsOf: (question: Q) => { name: string; estimate: number | null }[],
): { question: string; name: string; estimate: number | null }[] {
  const labels = csvQuestionLabels(questions);
  return questions.flatMap((question, index) => rowsOf(question).map((row) => ({ question: labels[index]!, ...row })));
}

export function serializeGroupEstimateCsv(rows: { question: string; name: string; estimate: number | null }[]): string {
  return (
    UTF8_BOM +
    [
      GROUP_CSV_COLUMNS.join(","),
      ...rows.map((row) => `${asText(row.question)},${asText(row.name)},${row.estimate ?? ""}`),
    ].join("\n")
  );
}

/**
 * As `parseEstimateCsv`, each row matched first to a question by its text, or by the parent market its cell names
 * after shared text, then to that question's option by name.
 */
export function parseGroupEstimateCsv(
  text: string,
  questions: CsvQuestion[],
): (ParsedEstimate & { parentMarket: string })[] {
  const [header, ...rows] = parseCsvRows(text);
  const columns = header?.map((cell) => cell.trim().toLowerCase()) ?? [];
  const questionAt = columns.indexOf(GROUP_CSV_COLUMNS[0]);
  const nameAt = columns.indexOf(GROUP_CSV_COLUMNS[1]);
  const estimateAt = columns.indexOf(GROUP_CSV_COLUMNS[2]);
  if (columns.length !== GROUP_CSV_COLUMNS.length || [questionAt, nameAt, estimateAt].includes(-1)) {
    throw new Error(`The first row must be: ${GROUP_CSV_COLUMNS.join(",")}`);
  }
  if (rows.length === 0) throw new Error("No rows under the header.");

  const labels = csvQuestionLabels(questions);
  const byText = new Map<string, { question: CsvQuestion; label: string }[]>();
  questions.forEach((question, index) => {
    const key = questionKey(question.question);
    byText.set(key, [...(byText.get(key) ?? []), { question, label: labels[index]! }]);
  });
  const byMarket = new Map(questions.map((question) => [question.parentMarket.toLowerCase(), question]));

  const questionOf = (cell: string, line: number): CsvQuestion => {
    const keys = cellKey(cell);
    const matches = keys.map((key) => byText.get(key)).find(Boolean);
    if (matches && matches.length > 1) {
      const named = matches.map(({ label }) => `"${label}"`).join(" or ");
      throw new Error(`Row ${line}: ${matches.length} questions read "${cell}"; write it as ${named}.`);
    }
    if (matches) return matches[0]!.question;
    const market = keys.map((key) => MARKET_SUFFIX.exec(key)?.[1]).find(Boolean);
    if (!market) throw new Error(`Row ${line}: there is no question "${cell}".`);
    const question = byMarket.get(market);
    if (!question) throw new Error(`Row ${line}: market ${market} in "${cell}" is not a question on this page.`);
    return question;
  };
  const parsed = new Map<string, ParsedEstimate & { parentMarket: string }>();

  rows.forEach((cells, index) => {
    const line = index + 2;
    if (cells.length !== columns.length) {
      throw new Error(
        `Row ${line} has ${cells.length} ${cells.length === 1 ? "cell" : "cells"}; it needs ${columns.length}.`,
      );
    }
    const questionText = (cells[questionAt] ?? "").trim();
    const name = (cells[nameAt] ?? "").trim();
    if (!questionText) throw new Error(`Row ${line}: the question is missing.`);
    if (!name) throw new Error(`Row ${line}: the name is missing.`);

    const question = questionOf(questionText, line);
    const byName = new Map(question.scales.map((scale) => [scale.name.trim().toLowerCase(), scale]));
    const scale = cellKey(name)
      .map((key) => byName.get(key))
      .find(Boolean);
    if (!scale) throw new Error(`Row ${line}: "${questionText}" has no option named "${name}".`);

    parsed.set(scale.market.toLowerCase(), {
      parentMarket: question.parentMarket,
      scale,
      value: estimateCell(scale, (cells[estimateAt] ?? "").trim(), line),
    });
  });

  return [...parsed.values()];
}

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { StatusChip, type StatusTone } from "../StatusChip";

const SRC = path.join(import.meta.dirname, "..", "..", "..");
const STYLES = path.join(SRC, "styles");

let sheets: HTMLStyleElement[] = [];

/** The app's own stylesheets, so the pill's padding is computed as the browser would. */
beforeAll(() => {
  const files = [
    path.join(STYLES, "global.css"),
    ...readdirSync(path.join(STYLES, "tokens")).map((file) => path.join(STYLES, "tokens", file)),
  ];
  sheets = files.map((file) => {
    const style = document.createElement("style");
    style.textContent = readFileSync(file, "utf8");
    document.head.append(style);
    return style;
  });
});
afterAll(() => sheets.forEach((style) => style.remove()));
afterEach(cleanup);

/** The whole rendered pill, so an icon anywhere inside it counts. */
function renderPill(tone: StatusTone, label: string): HTMLElement {
  const { container } = render(<StatusChip tone={tone} label={label} />);
  const pill = container.firstElementChild;
  if (!(pill instanceof HTMLElement)) throw new Error("StatusChip rendered no element");
  return pill;
}

function horizontalPadding(pill: HTMLElement): [string, string] {
  const style = getComputedStyle(pill);
  return [style.paddingLeft, style.paddingRight];
}

describe("A1 status pills draw no icon in any tone", () => {
  it.each<[StatusTone, string]>([
    ["none", "Closed"],
    ["attention", "Status unknown"],
    ["done", "Resolved"],
    ["done", "Trading"],
  ])("A1: a %s pill labelled %s shows its label with no svg", (tone, label) => {
    const pill = renderPill(tone, label);

    expect(pill.textContent).toBe(label);
    expect(pill.querySelector("svg")).toBeNull();
  });

  it("A1: for any label, a pill of any tone shows its label with no svg", () => {
    const tones: readonly StatusTone[] = ["done", "attention", "none"];
    fc.assert(
      fc.property(
        fc.constantFrom(...tones),
        fc.stringMatching(/^[A-Za-z]{1,12}( [A-Za-z]{1,12}){0,2}$/),
        (tone, label) => {
          const pill = renderPill(tone, label);
          const text = pill.textContent;
          const svgs = pill.querySelectorAll("svg").length;
          cleanup();

          expect(text).toBe(label);
          expect(svgs).toBe(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("Implicit: no layout shift, the label keeps its padding", () => {
  it.each<[StatusTone, string]>([
    ["none", "Closed"],
    ["attention", "Status unknown"],
    ["done", "Resolved"],
    ["done", "Trading"],
  ])("Implicit: a %s pill labelled %s keeps its 8px horizontal padding", (tone, label) => {
    expect(horizontalPadding(renderPill(tone, label))).toEqual(["8px", "8px"]);
  });
});

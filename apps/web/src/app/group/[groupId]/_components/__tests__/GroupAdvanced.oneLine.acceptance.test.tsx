import { cleanup, render, within } from "@testing-library/react";
import fc from "fast-check";
import type { Chain } from "viem";
import { gnosis, mainnet } from "viem/chains";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SessionDetail } from "@/features/sessions/types";

import { GroupAdvanced } from "../GroupAdvanced";

const chainState = vi.hoisted((): { chain: Chain | undefined } => ({ chain: undefined }));

vi.mock("@/config/chains", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/chains")>();
  return {
    ...actual,
    get DEFAULT_CHAIN() {
      return chainState.chain ?? actual.DEFAULT_CHAIN;
    },
  };
});

type Member = Pick<SessionDetail, "id" | "parentMarket" | "question">;

const LABEL = "Advanced: trade or add liquidity for the outcome tokens on Seer";

const member = (id: string, question: string): Member => ({
  id,
  parentMarket: `0x${id.padStart(40, "a")}`,
  question,
});

const membersOf = (count: number): Member[] =>
  Array.from({ length: count }, (_, index) => member(String(index + 1), `Question number ${index + 1}?`));

function textOffset(root: HTMLElement, target: Node): number {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (target.contains(node)) return offset;
    offset += node.textContent?.length ?? 0;
  }
  throw new Error("link has no text in the paragraph");
}

function expectOneLine(container: HTMLElement, questions: number) {
  const paragraphs = container.querySelectorAll("p");
  expect(paragraphs).toHaveLength(1);
  const [line] = paragraphs;
  if (!line) throw new Error("no paragraph");

  expect(container.querySelector("ul, ol, li")).toBeNull();
  expect(within(container).queryByRole("list")).toBeNull();

  const links = within(line).getAllByRole("link");
  expect(links).toHaveLength(questions);
  expect(within(container).getAllByRole("link")).toHaveLength(questions);

  const text = line.textContent ?? "";
  const labelStart = text.indexOf(LABEL);
  expect(labelStart).toBeGreaterThanOrEqual(0);
  for (const link of links) {
    expect(link.textContent ?? "").not.toContain(LABEL);
    expect(textOffset(line, link)).toBeGreaterThanOrEqual(labelStart + LABEL.length);
  }
}

afterEach(() => {
  cleanup();
  chainState.chain = undefined;
});

describe("the group page's Advanced line", () => {
  it("A1: two questions give one paragraph with the Advanced label followed by two links, no list", () => {
    chainState.chain = gnosis;
    const { container } = render(
      <GroupAdvanced
        members={[member("13", "Which events, Sun 1 Nov, will be rated?"), member("14", "Which events, Mon 2 Nov?")]}
      />,
    );

    expectOneLine(container, 2);
  });

  it("A1: one question gives one paragraph with the Advanced label followed by one link, no list", () => {
    chainState.chain = gnosis;
    const { container } = render(<GroupAdvanced members={[member("13", "Which events, Sun 1 Nov, will be rated?")]} />);

    expectOneLine(container, 1);
  });

  it("A1 property: any number of questions gives one paragraph with the label followed by one link per question, no list", () => {
    chainState.chain = gnosis;
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 8 }), (count) => {
        const { container } = render(<GroupAdvanced members={membersOf(count)} />);
        try {
          expectOneLine(container, count);
        } finally {
          cleanup();
        }
      }),
      { numRuns: 30, seed: 20261202 },
    );
  });

  it("A2: with no Seer URL (a chain Seer does not serve) it renders nothing", () => {
    chainState.chain = mainnet;
    const { container } = render(
      <GroupAdvanced
        members={[member("13", "Which events, Sun 1 Nov, will be rated?"), member("14", "Which events, Mon 2 Nov?")]}
      />,
    );

    expect(container.innerHTML).toBe("");
  });

  it("A2: with no questions there is no Seer URL and it renders nothing", () => {
    chainState.chain = gnosis;
    const { container } = render(<GroupAdvanced members={[]} />);

    expect(container.innerHTML).toBe("");
  });

  it("A2 paired: on the chain Seer serves, the same questions render the line", () => {
    chainState.chain = gnosis;
    const { container } = render(
      <GroupAdvanced
        members={[member("13", "Which events, Sun 1 Nov, will be rated?"), member("14", "Which events, Mon 2 Nov?")]}
      />,
    );

    expect(container.innerHTML).not.toBe("");
  });
});

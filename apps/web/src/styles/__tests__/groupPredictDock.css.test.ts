import { readFileSync } from "node:fs";
import { join } from "node:path";

import postcss, { type AtRule, type Rule } from "postcss";
import { describe, expect, it } from "vitest";

const css = postcss.parse(readFileSync(join(__dirname, "..", "global.css"), "utf8"));

/** Each media query's selectors and their declarations, as `prop: value` strings. */
function rulesByMedia(): Map<string, Map<string, string[]>> {
  const found = new Map<string, Map<string, string[]>>();
  css.walkRules((rule: Rule) => {
    const parent = rule.parent;
    const media = parent?.type === "atrule" && (parent as AtRule).name === "media" ? (parent as AtRule).params : "";
    const rules = found.get(media) ?? new Map<string, string[]>();
    for (const selector of rule.selectors) {
      const decls: string[] = [];
      rule.walkDecls((decl) => void decls.push(`${decl.prop}: ${decl.value}`));
      rules.set(selector, [...(rules.get(selector) ?? []), ...decls]);
    }
    found.set(media, rules);
  });
  return found;
}

describe("the group Predict dock's CSS (F4)", () => {
  it("gives the dock a leaving animation wherever it is sticky, with and without reduced motion", () => {
    const media = rulesByMedia();
    const sticky = [...media].filter(([, rules]) =>
      [".group-predict-dock", ".predict-dock"].some((selector) => rules.get(selector)?.includes("position: sticky")),
    );
    expect(sticky.length).toBeGreaterThan(0);

    for (const [query, rules] of sticky) {
      const selector = rules.get(".group-predict-dock")?.includes("position: sticky")
        ? ".group-predict-dock[data-leaving]"
        : ".predict-dock[data-leaving]";
      const leaving = (rules.get(selector) ?? []).filter((decl) => decl.startsWith("animation:"));
      expect(leaving, `${selector} in @media ${query}`).toHaveLength(1);

      const reduced = media.get(`${query} and (prefers-reduced-motion: reduce)`);
      const own =
        reduced?.get(selector) ?? media.get("(max-width: 767px) and (prefers-reduced-motion: reduce)")?.get(selector);
      expect(
        own?.some((decl) => decl.startsWith("animation:")),
        `${selector} reduced in @media ${query}`,
      ).toBe(true);
    }
  });
});

describe("the group Predict dock pinned on a phone", () => {
  it("lets its panel wrap, so a note under Predict takes a row of its own", () => {
    const pinned = [...rulesByMedia()].flatMap(([query, rules]) =>
      (rules.get(".group-predict-dock[data-stuck] .predict-dock-panel") ?? []).map((decl) => `${query}: ${decl}`),
    );
    expect(pinned.filter((decl) => decl.endsWith("flex-wrap: nowrap"))).toEqual([]);
  });
});

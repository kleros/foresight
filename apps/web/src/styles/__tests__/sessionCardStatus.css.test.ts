import { readFileSync } from "node:fs";
import { join } from "node:path";

import postcss, { type Rule } from "postcss";
import { describe, expect, it } from "vitest";

const css = postcss.parse(readFileSync(join(__dirname, "..", "tokens", "foresight-components.css"), "utf8"));

function declarations(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  css.walkRules((rule: Rule) => {
    if (rule.selectors.includes(selector)) rule.walkDecls((decl) => void (found[decl.prop] = decl.value));
  });
  return found;
}

describe("the session card's status badge CSS", () => {
  it("sits the badge in the banner's top-right corner, clear of the edges", () => {
    expect(declarations(".fs-session-card__banner").position).toMatch(/^(absolute|relative)$/);
    const slot = declarations(".fs-session-card__status");
    expect(slot.position).toBe("absolute");
    expect(slot.left).toBeUndefined();
    for (const edge of [slot.top, slot.right]) expect(Number.parseFloat(edge ?? "0")).toBeGreaterThanOrEqual(12);
  });

  it("rounds the badge into a pill", () => {
    expect(declarations(".fs-session-card__status .fs-status")["border-radius"]).toBe("9999px");
  });

  it("does not tint a resolved card", () => {
    let tinted = false;
    css.walkRules((rule: Rule) => {
      if (rule.selector.includes("fs-session-card--resolved")) tinted = true;
    });
    expect(tinted).toBe(false);
  });
});

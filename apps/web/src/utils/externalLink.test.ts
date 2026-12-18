import { afterEach, describe, expect, it, vi } from "vitest";

import { openExternalUrl } from "./externalLink";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("openExternalUrl", () => {
  it("opens the URL without an opener after the user confirms its host", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    openExternalUrl("https://example.com/page");
    expect(open).toHaveBeenCalledWith("https://example.com/page", "_blank", "noopener,noreferrer");
  });

  it("opens nothing and does not throw when the URL cannot be parsed", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const RealURL = URL;
    vi.stubGlobal(
      "URL",
      class extends RealURL {
        constructor(input: string | URL, base?: string | URL) {
          if (String(input).length > 1000) throw new TypeError("Invalid URL");
          super(input, base);
        }
      },
    );
    expect(() => openExternalUrl(`https://example.com/${"a".repeat(2000)}`)).not.toThrow();
    expect(confirm).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

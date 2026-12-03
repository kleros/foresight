import { describe, expect, it } from "vitest";

import { splitDescriptions } from "../descriptions";

describe("splitDescriptions", () => {
  it("keeps the leading sentences every member shares apart from each member's own", () => {
    expect(
      splitDescriptions([
        "Every event, priced by the crowd. Covers Sun 1 – Tue 3 Nov.",
        "Every event, priced by the crowd. Covers Wed 4 Nov.",
      ]),
    ).toEqual({ shared: "Every event, priced by the crowd.", own: ["Covers Sun 1 – Tue 3 Nov.", "Covers Wed 4 Nov."] });
  });

  it("shares nothing where the first sentences differ", () => {
    expect(splitDescriptions(["Main strand.", "Debut strand."])).toEqual({
      shared: null,
      own: ["Main strand.", "Debut strand."],
    });
  });

  it("shares a description every member carries whole, and leaves no member its own", () => {
    expect(splitDescriptions(["Same. Text.", "Same. Text."])).toEqual({ shared: "Same. Text.", own: [null, null] });
  });

  it("gives a lone member its whole description, and a missing one nothing", () => {
    expect(splitDescriptions(["Only one."])).toEqual({ shared: null, own: ["Only one."] });
    expect(splitDescriptions(["A.", null])).toEqual({ shared: null, own: ["A.", null] });
  });
});

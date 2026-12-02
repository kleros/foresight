import { describe, expect, it } from "vitest";

import { legacyAppHref, legacySessions } from "../curatedListing";
import { NO_FILTERS } from "../listing";

/** 2026-08-01, between the Session 2 and Session 3 trading ends. */
const AUG_2026 = Date.UTC(2026, 7, 1) / 1000;

const names = (sessions: { name: string }[]) => sessions.map(({ name }) => name);

describe("legacySessions", () => {
  it("lists all three movies sessions, each linking out to the legacy UI", () => {
    const sessions = legacySessions(NO_FILTERS, AUG_2026);

    expect(names(sessions)).toEqual([
      "Movies Experiment - Session 3",
      "Movies Experiment - Session 2",
      "Movies Experiment",
    ]);
    expect(sessions.map(({ href }) => href)).toEqual([
      "https://movies-r3.foresight.kleros.io",
      "https://movies-r2.foresight.kleros.io",
      "https://movies.foresight.kleros.io",
    ]);
  });

  it("splits open from closed on the trading end", () => {
    expect(names(legacySessions({ query: "", state: "open" }, AUG_2026))).toEqual(["Movies Experiment - Session 3"]);
    expect(names(legacySessions({ query: "", state: "closed" }, AUG_2026))).toEqual([
      "Movies Experiment - Session 2",
      "Movies Experiment",
    ]);
  });

  it("matches a search term case-insensitively", () => {
    expect(legacySessions({ query: "SESSION 2", state: "all" }, AUG_2026)).toHaveLength(1);
    expect(legacySessions({ query: "devcon", state: "all" }, AUG_2026)).toHaveLength(0);
  });
});

describe("legacyAppHref", () => {
  it("sends the Devcon side-event sessions to their legacy apps, whatever the address case", () => {
    expect(legacyAppHref("0xF094A219F85FC9880362FE096BD489BCCB9B5359")).toBe(
      "https://devcon-satisfaction.foresight.kleros.io",
    );
    expect(legacyAppHref("0xd1d81ec6c50cac45c9930f31f837b62eedfaefc4")).toBe(
      "https://devcon-attendance.foresight.kleros.io",
    );
  });

  it("leaves sessions traded on this app on their market page", () => {
    expect(legacyAppHref("0x2156d7c5ff280c87f0c9690c0f20a9a8f984a9e9")).toBeUndefined();
  });
});

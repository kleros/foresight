// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Acceptance test A1 of issue 2026-11-26-foresight-session-groups-0-loop: the Devcon sessions 13 / 14 / 15,
 * recorded from indexer f4792e4, are a committed fixture under `__fixtures__/devcon/`, JSON files only.
 */

const FIXTURE_DIR = path.resolve(import.meta.dirname, "../__fixtures__/devcon");
const DEVCON_SESSIONS = ["13", "14", "15"];
/** The one owner who traded in more than one Devcon session. */
const MULTI_SESSION_TRADER = "0x5e7b645d5bf86750cb1913122ba8a8545e2a9fd1";

type ChildMarketRow = { id: string; session_id: string; parentOutcomeIndex: string };
type PredictionRow = { executor_id: string; childMarket: { session_id: string; parentOutcomeIndex: string } };
type ExecutorRow = { id: string; owner: string };

const cache = new Map<string, unknown>();
function readFixture<T>(file: string): T {
  if (!cache.has(file)) cache.set(file, JSON.parse(readFileSync(path.join(FIXTURE_DIR, file), "utf8")));
  return cache.get(file) as T;
}

const events = () => readFixture<{ ChildMarket: ChildMarketRow[] }>("live.json").ChildMarket;
const predictions = () => readFixture<PredictionRow[]>("preds.json");
const executors = () => readFixture<ExecutorRow[]>("execs.json");

describe("Devcon fixture", () => {
  it("has a README line naming the indexer commit and the record date", () => {
    const readme = readFileSync(path.join(FIXTURE_DIR, "README.md"), "utf8");
    const line = readme.split("\n").find((row) => row.includes("f4792e4"));
    expect(line, "a README line naming f4792e4").toBeDefined();
    expect(line).toMatch(/2026-11-26/);
  });

  it("holds the recorded JSON files and none of the review's scripts", () => {
    for (const file of ["live.json", "preds.json", "execs.json"]) {
      expect(existsSync(path.join(FIXTURE_DIR, file)), file).toBe(true);
    }
    const scripts = readdirSync(FIXTURE_DIR).filter((file) => /\.(mjs|cjs|js|ts)$/.test(file));
    expect(scripts).toEqual([]);
  });

  it("finds 75 events across the three Devcon sessions", () => {
    const rows = events();
    expect(rows).toHaveLength(75);
    expect(new Set(rows.map((row) => row.id)).size).toBe(75);
    expect([...new Set(rows.map((row) => row.session_id))].sort()).toEqual(DEVCON_SESSIONS);

    const perSession = Object.fromEntries(
      DEVCON_SESSIONS.map((id) => [id, rows.filter((row) => row.session_id === id).length]),
    );
    expect(perSession).toEqual({ "13": 27, "14": 24, "15": 24 });
  });

  it("finds trader 0x5e7b…9fd1's predictions in each of the three sessions", () => {
    const owned = new Set(
      executors()
        .filter((executor) => executor.owner.toLowerCase() === MULTI_SESSION_TRADER)
        .map((executor) => executor.id.toLowerCase()),
    );
    expect(owned.size, "an executor owned by the trader").toBeGreaterThan(0);

    const theirs = predictions().filter((prediction) => owned.has(prediction.executor_id.toLowerCase()));
    for (const session of DEVCON_SESSIONS) {
      expect(
        theirs.filter((prediction) => prediction.childMarket.session_id === session).length,
        `predictions in session ${session}`,
      ).toBeGreaterThan(0);
    }
  });
});

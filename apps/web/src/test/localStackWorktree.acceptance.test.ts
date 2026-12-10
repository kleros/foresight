// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const RUN_TIMEOUT_MS = 60_000;
const STACK_START_MARKER = "<<fixture: tmux new-session>>";

const CONTRACTS_ENV = "packages/contracts/.env";
const OTHER_ENV_FILES = ["apps/web/.env.local", "apps/web/.env.gnosis-fork", "apps/indexer/.env"];
const ENV_FILES = [CONTRACTS_ENV, ...OTHER_ENV_FILES];
const NETWORKS = ["gnosis-fork", "localhost"] as const;

const HOUR_S = 3600;
const nowS = () => Math.floor(Date.now() / 1000);

type Fixture = { base: string; main: string; worktree: string; bin: string; log: string };

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_")) delete env[key];
  }
  return env;
}

function git(cwd: string, args: string[]) {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd, env: gitEnv(), encoding: "utf8" },
  );
}

function copyFromRepo(main: string, relative: string) {
  const target = path.join(main, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(path.join(REPO_ROOT, relative), target);
}

function writeStub(bin: string, name: string, body: string) {
  const file = path.join(bin, name);
  writeFileSync(file, `#!/bin/sh\necho "${name} $*" >> "$FIXTURE_STUB_LOG"\n${body}\n`);
  chmodSync(file, 0o755);
}

function buildFixture(): Fixture {
  const base = mkdtempSync(path.join(os.tmpdir(), "local-stack-worktree-"));
  const main = path.join(base, "main");
  const worktree = path.join(base, "worktree");
  const bin = path.join(base, "bin");
  const log = path.join(base, "stubs.log");
  mkdirSync(main);
  mkdirSync(bin);

  cpSync(path.join(REPO_ROOT, "scripts"), path.join(main, "scripts"), { recursive: true });
  const tracked = git(REPO_ROOT, ["ls-files"]).split("\n");
  const wanted = tracked.filter(
    (file) =>
      ["package.json", "yarn.lock", ".gitignore", ".yarnrc.yml"].includes(file) ||
      /^(apps|packages)\/[^/]+\/package\.json$/.test(file) ||
      /^(apps|packages)\/[^/]+\/\.env[^/]*\.example$/.test(file) ||
      file === "packages/contracts/deployments/gnosis/SessionFactory.json",
  );
  for (const file of wanted) copyFromRepo(main, file);

  git(main, ["init", "-q", "-b", "main"]);
  git(main, ["add", "-A"]);
  git(main, ["commit", "-q", "-m", "fixture"]);
  for (const file of ENV_FILES) {
    writeFileSync(path.join(main, file), `FIXTURE_MAIN_CHECKOUT_${file.replace(/\W/g, "_")}=${Math.random()}\n`);
  }
  git(main, ["worktree", "add", "-q", "--detach", worktree, "HEAD"]);

  for (const name of ["docker", "jq", "yq", "lsof", "yarn"]) writeStub(bin, name, "exit 0");
  writeStub(bin, "curl", "exit 1");
  writeStub(
    bin,
    "tmux",
    [
      'if [ "$1" = "new-session" ]; then',
      `  echo "${STACK_START_MARKER}"`,
      ...ENV_FILES.map((file) => `  [ -f "$PWD/${file}" ] && echo "present-at-start ${file}" >> "$FIXTURE_STUB_LOG"`),
      "fi",
      'if [ "$1" = "split-window" ]; then echo "%1"; fi',
      "exit 0",
    ].join("\n"),
  );

  return { base, main, worktree, bin, log };
}

function setEnvFiles(fixture: Fixture, present: string[]) {
  for (const file of ENV_FILES) rmSync(path.join(fixture.worktree, file), { force: true });
  for (const file of present) copyFileSync(path.join(fixture.main, file), path.join(fixture.worktree, file));
}

function setMtime(file: string, seconds: number) {
  utimesSync(file, seconds, seconds);
}

function workspaceManifests(fixture: Fixture) {
  return git(fixture.worktree, ["ls-files"])
    .split("\n")
    .filter((file) => /^(apps|packages)\/[^/]+\/package\.json$/.test(file));
}

function dependencyManifests(fixture: Fixture) {
  return ["yarn.lock", "package.json", ...workspaceManifests(fixture)];
}

function nodeModulesDirs(fixture: Fixture) {
  return [
    "node_modules",
    ...workspaceManifests(fixture)
      .map((manifest) => path.join(path.dirname(manifest), "node_modules"))
      .filter((dir) => existsSync(path.join(REPO_ROOT, dir))),
  ];
}

function restoreManifests(fixture: Fixture, at: number) {
  for (const file of dependencyManifests(fixture)) {
    const target = path.join(fixture.worktree, file);
    copyFileSync(path.join(REPO_ROOT, file), target);
    setMtime(target, at);
  }
}

function removeDependencies(fixture: Fixture) {
  for (const dir of nodeModulesDirs(fixture)) rmSync(path.join(fixture.worktree, dir), { recursive: true, force: true });
  rmSync(path.join(fixture.worktree, ".yarn"), { recursive: true, force: true });
}

function linkInstalledTree(relativeDir: string, worktree: string, installedAt: number) {
  const source = path.join(REPO_ROOT, relativeDir);
  const target = path.join(worktree, relativeDir);
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(source)) {
    const from = path.join(source, entry);
    const to = path.join(target, entry);
    if (lstatSync(from).isSymbolicLink()) {
      symlinkSync(readlinkSync(from), to);
    } else if (entry === ".yarn-state.yml") {
      copyFileSync(from, to);
      setMtime(to, installedAt);
    } else {
      symlinkSync(from, to);
    }
  }
  setMtime(target, installedAt);
}

function freshDependencies(fixture: Fixture) {
  const installedAt = nowS() - HOUR_S;
  removeDependencies(fixture);
  restoreManifests(fixture, installedAt - 24 * HOUR_S);
  for (const dir of nodeModulesDirs(fixture)) linkInstalledTree(dir, fixture.worktree, installedAt);
  const installState = path.join(fixture.worktree, ".yarn", "install-state.gz");
  mkdirSync(path.dirname(installState), { recursive: true });
  copyFileSync(path.join(REPO_ROOT, ".yarn", "install-state.gz"), installState);
  setMtime(installState, installedAt);
  setMtime(path.dirname(installState), installedAt);
}

function missingDependencies(fixture: Fixture) {
  removeDependencies(fixture);
  restoreManifests(fixture, nowS() - 24 * HOUR_S);
}

const UNINSTALLED_DEPENDENCY = "fixture-uninstalled-dependency";

function staleDependencies(fixture: Fixture) {
  freshDependencies(fixture);
  const manifest = path.join(fixture.worktree, "apps/web/package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  pkg.dependencies = { ...pkg.dependencies, [UNINSTALLED_DEPENDENCY]: "1.0.0" };
  writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
  appendFileSync(
    path.join(fixture.worktree, "yarn.lock"),
    [
      "",
      `"${UNINSTALLED_DEPENDENCY}@npm:1.0.0":`,
      "  version: 1.0.0",
      `  resolution: "${UNINSTALLED_DEPENDENCY}@npm:1.0.0"`,
      "  languageName: node",
      "  linkType: hard",
      "",
    ].join("\n"),
  );
}

function runStart(fixture: Fixture, network: string) {
  writeFileSync(fixture.log, "");
  const env: NodeJS.ProcessEnv = { ...gitEnv() };
  for (const key of Object.keys(env)) {
    if (key.startsWith("VITEST") || key === "TMUX") delete env[key];
  }
  env.PATH = `${fixture.bin}:${path.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`;
  env.FIXTURE_STUB_LOG = fixture.log;
  env.LOCAL_STACK_TIMEOUT = "0";
  const result = spawnSync("bash", ["-c", '"$0" start "$1" 2>&1', "./scripts/local-stack.sh", network], {
    cwd: fixture.worktree,
    env,
    encoding: "utf8",
    timeout: RUN_TIMEOUT_MS,
  });
  const output = result.stdout ?? "";
  const stubLog = readFileSync(fixture.log, "utf8");
  return {
    output,
    beforeStart: output.split(STACK_START_MARKER)[0],
    started: stubLog.split("\n").some((line) => line.startsWith("tmux new-session")),
    presentAtStart: ENV_FILES.filter((file) => stubLog.includes(`present-at-start ${file}`)),
  };
}

type Run = ReturnType<typeof runStart>;

function subsets<T>(items: T[]): T[][] {
  return Array.from({ length: 2 ** items.length }, (_, mask) => items.filter((_, i) => mask & (1 << i)));
}

function nonEmptyLines(text: string) {
  return new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  );
}

function linesOnlyInEvery(runs: Run[], baselines: Run[]) {
  const baselineLines = new Set(baselines.flatMap((run) => [...nonEmptyLines(run.beforeStart)]));
  const [first, ...rest] = runs.map((run) => nonEmptyLines(run.beforeStart));
  return [...first].filter((line) => rest.every((lines) => lines.has(line)) && !baselineLines.has(line));
}

function compareWithBaseline(fixture: Fixture, network: string, prepare: () => void, prepareBaseline: () => void) {
  const baselines: Run[] = [];
  const runs: Run[] = [];
  for (let round = 0; round < 2; round++) {
    prepareBaseline();
    baselines.push(runStart(fixture, network));
    prepare();
    runs.push(runStart(fixture, network));
  }
  return { baselines, runs, warnings: linesOnlyInEvery(runs, baselines) };
}

const ENV_DIRS = [...new Set(ENV_FILES.map((file) => path.dirname(file)))];

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentions(text: string, name: string) {
  return new RegExp(`(^|[^\\w.-])${escapeRegExp(name)}($|[^\\w.-])`).test(text);
}

function names(output: string, file: string) {
  if (mentions(output, file)) return true;
  const dir = path.dirname(file);
  const otherDirs = ENV_DIRS.filter((other) => other !== dir);
  return output
    .split(dir)
    .slice(1)
    .some((after) => {
      const nextDir = Math.min(
        after.length,
        ...otherDirs.map((other) => after.indexOf(other)).filter((index) => index >= 0),
      );
      return mentions(after.slice(0, nextDir), path.basename(file));
    });
}

let fixture: Fixture;

beforeAll(() => {
  fixture = buildFixture();
});

afterAll(() => {
  if (fixture) rmSync(fixture.base, { recursive: true, force: true });
});

describe("local-stack start in a fresh git worktree", () => {
  describe.each(NETWORKS)("start %s", (network) => {
    it(
      "A1 with no packages/contracts/.env, copies the main checkout's env files before starting or stops naming every missing one, for every mix of the other env files",
      () => {
        for (const presentOthers of subsets(OTHER_ENV_FILES)) {
          freshDependencies(fixture);
          setEnvFiles(fixture, presentOthers);
          const missing = ENV_FILES.filter((file) => !presentOthers.includes(file));
          const run = runStart(fixture, network);
          const context = `present: [${presentOthers.join(", ")}]\n${run.output}`;

          if (run.started) {
            expect(run.presentAtStart, context).toEqual(ENV_FILES);
            for (const file of missing) {
              expect(readFileSync(path.join(fixture.worktree, file), "utf8"), `${file}\n${context}`).toBe(
                readFileSync(path.join(fixture.main, file), "utf8"),
              );
            }
          } else {
            for (const file of missing) expect(names(run.output, file), `${file} not named\n${context}`).toBe(true);
          }
        }
      },
      RUN_TIMEOUT_MS * 8,
    );

    it(
      "A1 with every env file already in the worktree, goes on to start the stack",
      () => {
        freshDependencies(fixture);
        setEnvFiles(fixture, ENV_FILES);

        const run = runStart(fixture, network);

        expect(run.started, run.output).toBe(true);
        expect(run.presentAtStart).toEqual(ENV_FILES);
      },
      RUN_TIMEOUT_MS,
    );

    it(
      "A2 warns before starting when node_modules is missing, and not when it is up to date",
      () => {
        const { baselines, runs, warnings } = compareWithBaseline(
          fixture,
          network,
          () => {
            setEnvFiles(fixture, ENV_FILES);
            missingDependencies(fixture);
          },
          () => {
            setEnvFiles(fixture, ENV_FILES);
            freshDependencies(fixture);
          },
        );

        for (const baseline of baselines) expect(baseline.started, baseline.output).toBe(true);
        expect(warnings, runs.map((run) => run.output).join("\n---\n")).not.toEqual([]);
      },
      RUN_TIMEOUT_MS * 4,
    );

    it(
      "A2 warns before starting when a manifest asks for a dependency node_modules lacks, and not when it is up to date",
      () => {
        const { baselines, runs, warnings } = compareWithBaseline(
          fixture,
          network,
          () => {
            setEnvFiles(fixture, ENV_FILES);
            staleDependencies(fixture);
          },
          () => {
            setEnvFiles(fixture, ENV_FILES);
            freshDependencies(fixture);
          },
        );

        for (const baseline of baselines) expect(baseline.started, baseline.output).toBe(true);
        expect(warnings, runs.map((run) => run.output).join("\n---\n")).not.toEqual([]);
      },
      RUN_TIMEOUT_MS * 4,
    );

    it(
      "A1 A2 in a fresh worktree missing packages/contracts/.env and node_modules, warns about node_modules before starting, for every mix of the other env files",
      () => {
        for (const presentOthers of subsets(OTHER_ENV_FILES)) {
          const { runs, warnings } = compareWithBaseline(
            fixture,
            network,
            () => {
              setEnvFiles(fixture, presentOthers);
              missingDependencies(fixture);
            },
            () => {
              setEnvFiles(fixture, presentOthers);
              freshDependencies(fixture);
            },
          );
          const context = `present: [${presentOthers.join(", ")}]\n${runs.map((run) => run.output).join("\n---\n")}`;

          if (runs.some((run) => run.started)) expect(warnings, context).not.toEqual([]);
        }
      },
      RUN_TIMEOUT_MS * 32,
    );
  });
});

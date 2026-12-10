// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const CONTRACTS_ENV = "packages/contracts/.env";
const README_ENV_FILES = ["apps/web/.env.local", "apps/indexer/.env"];
const MANIFESTS = ["package.json", "yarn.lock", "apps/web/package.json", "apps/indexer/package.json"];

const bases: string[] = [];

afterEach(() => {
  for (const base of bases.splice(0)) rmSync(base, { recursive: true, force: true });
});

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_") || key.startsWith("VITEST") || key === "TMUX" || key === "GNOSIS_RPC_URL") {
      delete env[key];
    }
  }
  return env;
}

function git(cwd: string, args: string[]) {
  execFileSync(
    "git",
    ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, env: cleanEnv() },
  );
}

function writeFile(root: string, relative: string, content = "FIXTURE=1\n") {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function setMtime(file: string, seconds: number) {
  utimesSync(file, seconds, seconds);
}

function makeRepo() {
  const base = mkdtempSync(path.join(os.tmpdir(), "local-stack-env-"));
  bases.push(base);
  const repo = path.join(base, "repo");
  const bin = path.join(base, "bin");
  mkdirSync(bin);
  cpSync(path.join(REPO_ROOT, "scripts"), path.join(repo, "scripts"), { recursive: true });
  for (const manifest of MANIFESTS) writeFile(repo, manifest, "{}\n");
  writeFile(repo, ".gitignore", ".env*\nnode_modules\n.yarn\n");
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "fixture"]);

  for (const name of ["docker", "jq", "yq", "lsof", "yarn", "tmux"]) {
    const stub = path.join(bin, name);
    writeFileSync(stub, `#!/bin/sh\n[ "${name} $1" = "tmux new-session" ] && echo STACK_STARTED\nexit 0\n`);
    chmodSync(stub, 0o755);
  }
  const curl = path.join(bin, "curl");
  writeFileSync(curl, "#!/bin/sh\nexit 1\n");
  chmodSync(curl, 0o755);
  return { base, repo, bin };
}

function installAt(root: string, seconds: number) {
  for (const manifest of MANIFESTS) setMtime(path.join(root, manifest), seconds - 60);
  mkdirSync(path.join(root, "node_modules"), { recursive: true });
  writeFile(root, ".yarn/install-state.gz", "state");
  setMtime(path.join(root, ".yarn/install-state.gz"), seconds);
}

function start(root: string, bin: string, network: string, extraEnv: NodeJS.ProcessEnv = {}) {
  const result = spawnSync("bash", ["-c", '"$0" start "$1" 2>&1', "./scripts/local-stack.sh", network], {
    cwd: root,
    env: { ...cleanEnv(), PATH: `${bin}:/usr/bin:/bin`, LOCAL_STACK_TIMEOUT: "0", ...extraEnv },
    encoding: "utf8",
  });
  const output = result.stdout ?? "";
  return { output, started: output.includes("STACK_STARTED") };
}

const nowS = () => Math.floor(Date.now() / 1000);

describe("local-stack env files", () => {
  it("starts localhost in a clone set up per the README, with no contracts or gnosis-fork env", () => {
    const { repo, bin } = makeRepo();
    for (const file of README_ENV_FILES) writeFile(repo, file);
    installAt(repo, nowS());

    const run = start(repo, bin, "localhost");

    expect(run.started, run.output).toBe(true);
    expect(run.output).not.toContain("warning");
  });

  it("stops gnosis-fork naming packages/contracts/.env when no checkout has it", () => {
    const { repo, bin } = makeRepo();
    for (const file of README_ENV_FILES) writeFile(repo, file);
    installAt(repo, nowS());

    const run = start(repo, bin, "gnosis-fork");

    expect(run.started, run.output).toBe(false);
    expect(run.output).toContain(CONTRACTS_ENV);
    expect(run.output).toContain("public Gnosis RPC");
  });

  it("in a worktree whose main checkout lacks packages/contracts/.env, copies the rest and stops gnosis-fork naming it", () => {
    const { base, repo, bin } = makeRepo();
    for (const file of README_ENV_FILES) writeFile(repo, file, `MAIN ${file}\n`);
    const worktree = path.join(base, "worktree");
    git(repo, ["worktree", "add", "-q", "--detach", worktree, "HEAD"]);
    installAt(worktree, nowS());

    const run = start(worktree, bin, "gnosis-fork");

    expect(run.started, run.output).toBe(false);
    for (const file of README_ENV_FILES) expect(existsSync(path.join(worktree, file)), file).toBe(true);
    expect(run.output).toMatch(new RegExp(`not in the main checkout either: .*${CONTRACTS_ENV.replace(/\./g, "\\.")}`));
    expect(run.output).toContain(`${CONTRACTS_ENV} is missing`);
  });
});

describe("local-stack gnosis-fork RPC", () => {
  const RPC_URL = "https://fixture-rpc.example.invalid";

  it("starts gnosis-fork with no packages/contracts/.env when GNOSIS_RPC_URL is in the shell", () => {
    const { repo, bin } = makeRepo();
    for (const file of README_ENV_FILES) writeFile(repo, file);
    installAt(repo, nowS());

    const run = start(repo, bin, "gnosis-fork", { GNOSIS_RPC_URL: RPC_URL });

    expect(run.started, run.output).toBe(true);
    expect(run.output).not.toContain("public Gnosis RPC");
  });

  it("starts gnosis-fork with no packages/contracts/.env when GNOSIS_RPC_URL is in packages/contracts/.env.local", () => {
    const { repo, bin } = makeRepo();
    for (const file of README_ENV_FILES) writeFile(repo, file);
    writeFile(repo, "packages/contracts/.env.local", `export GNOSIS_RPC_URL="${RPC_URL}"\n`);
    installAt(repo, nowS());

    const run = start(repo, bin, "gnosis-fork");

    expect(run.started, run.output).toBe(true);
    expect(run.output).not.toContain("public Gnosis RPC");
  });

  it("warns that gnosis-fork reads the public Gnosis RPC when packages/contracts/.env has no GNOSIS_RPC_URL", () => {
    const { repo, bin } = makeRepo();
    for (const file of README_ENV_FILES) writeFile(repo, file);
    writeFile(repo, CONTRACTS_ENV, "GNOSIS_RPC_URL=\nDEPLOYER_PRIVATE_KEY=\n");
    installAt(repo, nowS());

    const run = start(repo, bin, "gnosis-fork");

    expect(run.started, run.output).toBe(true);
    expect(run.output).toContain("warning: GNOSIS_RPC_URL is not set");
  });
});

describe("local-stack dependency warning", () => {
  it("clears once yarn install rewrites its install state after a manifest change", () => {
    const { repo, bin } = makeRepo();
    for (const file of [...README_ENV_FILES, CONTRACTS_ENV]) writeFile(repo, file);
    const changedAt = nowS() - 60;
    installAt(repo, changedAt - 60);
    setMtime(path.join(repo, "apps/web/package.json"), changedAt);

    const before = start(repo, bin, "localhost");
    setMtime(path.join(repo, ".yarn/install-state.gz"), changedAt + 30);
    const after = start(repo, bin, "localhost");

    expect(before.output).toContain("apps/web/package.json changed after the last 'yarn install'");
    expect(after.output, after.output).not.toContain("warning");
    expect(after.started).toBe(true);
  });
});

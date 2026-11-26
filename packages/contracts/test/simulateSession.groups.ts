// Interface fixed by these tests: task `simulate-session` takes `--sizes 5,10,4`, and tasks/sessionGroupSeed.ts
// exports parseSizes(raw) and buildGroupDocuments(sizes), the metadata the seed writes for each session.
import { createRequire } from "node:module";

import { EXAMPLE_METADATA_URI } from "@foresight/session-metadata";
import { expect } from "chai";
import hre from "hardhat";

type GroupMemberDocument = {
  schemaVersion: number;
  session: { title: string };
  children: { outcomeIndex: number }[];
  group: { key: string; index: number };
};

type SessionGroupSeed = {
  parseSizes(raw: string | undefined): number[] | undefined;
  buildGroupDocuments(sizes: readonly number[]): GroupMemberDocument[];
};

// required at call time so a load failure fails only these tests
function loadSeed(): SessionGroupSeed {
  return createRequire(__filename)("../tasks/sessionGroupSeed") as SessionGroupSeed;
}

/** Deterministic size lists of length 1..4 with sizes 2..12. */
function sizeLists(): number[][] {
  const lists: number[][] = [];
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
  for (let i = 0; i < 40; i++) {
    const length = 1 + (next() % 4);
    lists.push(Array.from({ length }, () => 2 + (next() % 11)));
  }
  return lists;
}

describe("simulate-session --sizes: argument parsing", function () {
  it("declares a sizes parameter on the task", function () {
    const task = hre.tasks["simulate-session"];
    expect(task, "simulate-session is registered").to.not.equal(undefined);
    expect(task?.paramDefinitions).to.have.property("sizes");
  });

  it("parses 5,10,4 to three sessions of 5, 10 and 4 events", function () {
    expect(loadSeed().parseSizes("5,10,4")).to.deep.equal([5, 10, 4]);
  });

  it("parses a single size to one session", function () {
    expect(loadSeed().parseSizes("3")).to.deep.equal([3]);
  });

  it("returns no size list when --sizes is absent", function () {
    expect(loadSeed().parseSizes(undefined)).to.equal(undefined);
  });

  it("round-trips any comma-joined list of sizes, in order", function () {
    const { parseSizes } = loadSeed();
    for (const sizes of sizeLists()) {
      expect(parseSizes(sizes.join(",")), sizes.join(",")).to.deep.equal(sizes);
    }
  });
});

describe("simulate-session --sizes: metadata it writes", function () {
  it("writes one document per size for 5,10,4, with that many events each", function () {
    const documents = loadSeed().buildGroupDocuments([5, 10, 4]);
    expect(documents).to.have.length(3);
    expect(documents.map((document) => document.children.length)).to.deep.equal([5, 10, 4]);
    for (const document of documents) {
      expect(document.children.map((child) => child.outcomeIndex)).to.deep.equal([
        ...Array(document.children.length).keys(),
      ]);
    }
  });

  it("gives the three documents one group key and indexes 0, 1, 2", function () {
    const documents = loadSeed().buildGroupDocuments([5, 10, 4]);
    const keys = new Set(documents.map((document) => document.group.key));
    expect(keys.size).to.equal(1);
    expect([...keys][0]).to.be.a("string").and.not.equal("");
    expect(documents.map((document) => document.group.index)).to.deep.equal([0, 1, 2]);
  });

  it("shares one key and indexes members in list order, for any size list", function () {
    const { buildGroupDocuments } = loadSeed();
    for (const sizes of sizeLists()) {
      const documents = buildGroupDocuments(sizes);
      const label = sizes.join(",");
      expect(documents, label).to.have.length(sizes.length);
      expect(new Set(documents.map((document) => document.group.key)).size, label).to.equal(1);
      expect(
        documents.map((document) => document.group.index),
        label,
      ).to.deep.equal([...sizes.keys()]);
      expect(
        documents.map((document) => document.children.length),
        label,
      ).to.deep.equal(sizes);
    }
  });

  it("writes documents of the shared metadata schema", function () {
    for (const document of loadSeed().buildGroupDocuments([5, 10, 4])) {
      expect(document.schemaVersion).to.equal(1);
      expect(document.session.title).to.be.a("string").and.not.equal("");
    }
  });
});

describe("simulate-session without --sizes", function () {
  it("deploys one session with the shared example metadata, as before", async function () {
    await hre.deployments.fixture(["SessionFactory"]);
    const deployment = await hre.deployments.get("SessionFactory");
    const sessionFactory = await hre.ethers.getContractAt("SessionFactory", deployment.address);
    const before = await sessionFactory.sessionCount();

    const log = console.log;
    console.log = () => undefined;
    try {
      await hre.run("simulate-session", {});
    } finally {
      console.log = log;
    }

    expect(await sessionFactory.sessionCount()).to.equal(before + 1n);
    const session = await sessionFactory.getSession(before);
    expect(session.metadataUri).to.equal(EXAMPLE_METADATA_URI);
  });
});

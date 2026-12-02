// Interface fixed by these tests: task `simulate-session` takes `--sizes 5,10,4`, and tasks/sessionGroupSeed.ts
// exports parseSizes(raw) and buildGroupDocuments(sizes), the metadata the seed writes for each session.
import { createRequire } from "node:module";

import { EXAMPLE_METADATA_URI } from "@foresight/session-metadata";
import { expect } from "chai";
import hre from "hardhat";

type GroupMemberDocument = {
  schemaVersion: number;
  session: { title: string; description?: string };
  children: { outcomeIndex: number; displayName: string }[];
  group: { key: string; index: number; title: string };
};

type SessionGroupSeed = {
  parseSizes(raw: string | undefined): number[] | undefined;
  buildGroupDocuments(sizes: readonly number[], key?: string): GroupMemberDocument[];
  memberQuestion(index: number): string;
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
    expect([...keys][0])
      .to.be.a("string")
      .and.not.equal("");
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

describe("simulate-session --sizes: text a visitor reads", function () {
  it("titles the group and asks a question per member, with no key or index in any text", function () {
    const { buildGroupDocuments, memberQuestion } = loadSeed();
    const documents = buildGroupDocuments([5, 10, 4], "group-k3y");
    const questions = documents.map((_, index) => memberQuestion(index));

    expect(new Set(documents.map((document) => document.group.title)).size).to.equal(1);
    expect(new Set(questions).size).to.equal(3);
    for (const [index, document] of documents.entries()) {
      const text = [
        document.group.title,
        document.session.title,
        document.session.description ?? "",
        questions[index]!,
        ...document.children.map((child) => child.displayName),
      ];
      for (const line of text) {
        expect(line, line).to.not.include("k3y");
        expect(line, line).to.not.match(/\bsession\b|\bgroup\b/i);
      }
      expect(document.session.title).to.not.equal(questions[index]);
    }
  });

  it("names every event of the group differently", function () {
    const names = loadSeed()
      .buildGroupDocuments([5, 10, 4])
      .flatMap((document) => document.children.map((child) => child.displayName));
    expect(new Set(names).size).to.equal(19);
  });
});

describe("simulate-liquidity: parent pool prices", function () {
  type Liquidity = { parentPrices(outcomeCount: number, sessionId: number): number[] };
  const parentPrices = (count: number, id: number) =>
    (createRequire(__filename)("../tasks/simulateLiquidity") as Liquidity).parentPrices(count, id);

  it("prices every outcome differently, below 1 sDAI in total, with one leader", function () {
    for (const count of [2, 4, 5, 10]) {
      for (const id of [0, 3, 7]) {
        const prices = parentPrices(count, id);
        expect(prices).to.have.length(count);
        expect(new Set(prices.map((price) => price.toFixed(4))).size).to.equal(count);
        expect(prices.reduce((sum, price) => sum + price, 0)).to.be.closeTo(0.95, 1e-9);
        for (const price of prices) expect(price).to.be.greaterThan(0);
      }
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

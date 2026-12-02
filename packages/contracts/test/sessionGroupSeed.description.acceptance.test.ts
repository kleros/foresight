import { createRequire } from "node:module";

import { expect } from "chai";

type GroupMemberDocument = {
  session: { title: string; description?: string };
  group: { key: string; index: number; title: string };
};

type SessionGroupSeed = {
  buildGroupDocuments(sizes: readonly number[], key?: string): GroupMemberDocument[];
  memberQuestion(index: number): string;
};

function loadSeed(): SessionGroupSeed {
  return createRequire(__filename)("../tasks/sessionGroupSeed") as SessionGroupSeed;
}

const firstSentence = (text: string): string => {
  const match = /^[\s\S]*?[.!?](?=\s|$)/.exec(text);
  return (match ? match[0] : text.split("\n")[0]!).trim();
};

const lastLine = (text: string): string => {
  const lines = text.trimEnd().split("\n");
  return lines[lines.length - 1]!.trim();
};

describe("seeded group member descriptions (acceptance)", function () {
  it("A1 gives every member a description that opens with shared text and ends with a line naming that member", function () {
    const { buildGroupDocuments, memberQuestion } = loadSeed();

    for (const sizes of [
      [3, 2],
      [5, 10, 4],
      [2, 2, 2, 2],
    ]) {
      const label = sizes.join(",");
      const documents = buildGroupDocuments(sizes, "group-acceptance");
      expect(documents, label).to.have.length(sizes.length);

      const descriptions = documents.map((document) => document.session.description);
      for (const description of descriptions) {
        expect(description, label).to.be.a("string");
        expect(description!.trim(), label).to.not.equal("");
      }
      const texts = descriptions as string[];

      const shared = firstSentence(texts[0]!);
      expect(shared, label).to.not.equal("");
      for (const text of texts) {
        expect(text.startsWith(shared), `${label}: "${text}" starts with "${shared}"`).to.equal(true);
        expect(firstSentence(text), label).to.equal(shared);
        expect(text.trim(), `${label}: more than the shared sentence`).to.not.equal(shared);
      }

      expect(new Set(texts).size, `${label}: descriptions differ after the shared text`).to.equal(texts.length);

      const lastLines = texts.map(lastLine);
      expect(new Set(lastLines).size, `${label}: each last line is member-specific`).to.equal(texts.length);
      for (const [index, document] of documents.entries()) {
        const line = lastLines[index]!;
        expect(line, label).to.not.equal(shared);
        const names = [document.session.title, memberQuestion(index)];
        expect(
          names.some((name) => line.toLowerCase().includes(name.toLowerCase())),
          `${label}: last line "${line}" names member ${index} (${names.join(" | ")})`,
        ).to.equal(true);
      }
    }
  });
});

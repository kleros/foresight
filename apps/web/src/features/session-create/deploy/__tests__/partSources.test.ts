import type { SessionMetadataDocument } from "@foresight/session-metadata";
import { createMemoryStorage } from "@foresight/tx-orchestrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { groupChain, groupDriver, SETTLE, TEST_TIMEOUT } from "./support/groupHarness";
import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { fakeIpfs } from "../../flow/__tests__/support/ipfs";
import { imageSlot, setImageFile } from "../../stores/imageStore";
import { MAX_SESSION_OUTCOMES, splitDraft } from "../../utils/splitDraft";
import { partSources } from "../partSources";

const PORTRAIT = { id: "img-1", title: "Portrait", fileName: "p.jpg" };

afterEach(() => {
  setImageFile("hero", null);
  setImageFile(imageSlot(PORTRAIT.id), null);
});

describe("A split draft's images", () => {
  it(
    "are uploaded before the first signature, so a reload that lost them and the outcome still finishes the group",
    async () => {
      const wide = wideDraft(MAX_SESSION_OUTCOMES + 1, { multi: true });
      const draft = { ...wide, outcomes: wide.outcomes.map((o, i) => (i === 21 ? { ...o, images: [PORTRAIT] } : o)) };
      const parts = splitDraft(draft, { questions: partQuestions(2), groupKey: "key-a" });
      expect(parts[1]?.draft.outcomes[0]?.id).toBe("o21");
      setImageFile("hero", new File(["hero"], "hero.jpg", { type: "image/jpeg" }));
      setImageFile(imageSlot(PORTRAIT.id), new File(["p"], "p.jpg", { type: "image/jpeg" }));

      const storage = createMemoryStorage();
      const ipfs = fakeIpfs();
      // Member 2's decision market: member 1 is a parent and four batches.
      const chain = groupChain({ refuse: (fn, ask) => fn === "openPhasedSession" && ask === 6 });
      const before = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        partition: () => parts,
        sources: partSources,
      });
      before.start();
      await vi.waitFor(() => expect(before.getProgress().stage).toBe("halted"), SETTLE);
      expect(chain.parents).toHaveLength(1);
      before.dispose();

      // The reload: no files survive, and the creator took o21 out of the draft.
      setImageFile("hero", null);
      setImageFile(imageSlot(PORTRAIT.id), null);
      const live = { ...draft, outcomes: draft.outcomes.filter((o) => o.id !== "o21") };
      const after = groupDriver({
        gateway: chain.gateway(),
        storage,
        ipfs,
        partition: () => splitDraft(live, { questions: partQuestions(2) }),
        sources: partSources,
      });
      after.start();
      await vi.waitFor(() => expect(after.getProgress().stage).toBe("complete"), SETTLE);

      expect(chain.parents).toHaveLength(2);
      const doc = ipfs.stored.get(chain.parents[1]!.metadataUri) as SessionMetadataDocument;
      expect(doc.group).toMatchObject({ key: "key-a", index: 1 });
      expect(doc.children[0]?.blocks).toContainEqual({
        type: "image",
        label: "Portrait",
        url: expect.stringContaining("p.jpg"),
      });
    },
    TEST_TIMEOUT,
  );
});

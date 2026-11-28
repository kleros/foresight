import { afterEach, describe, expect, it } from "vitest";

import { partQuestions, wideDraft } from "../../__tests__/support/wideDraft";
import { imageSlot, setImageFile } from "../../stores/imageStore";
import type { SessionDraft } from "../../types/draft";
import { splitDraft, type SplitPart } from "../../utils/splitDraft";
import { LostImagesError, memberSources } from "../memberSources";

const PORTRAIT = { id: "img-1", title: "Portrait", fileName: "portrait.jpg" };
const file = (name: string) => new File([name], name, { type: "image/jpeg" });

/** A 41-outcome draft whose second part opens with an outcome carrying one image. */
function split(): { draft: SessionDraft; second: SplitPart } {
  const wide = wideDraft(41, { multi: true });
  const draft = { ...wide, outcomes: wide.outcomes.map((o, i) => (i === 21 ? { ...o, images: [PORTRAIT] } : o)) };
  const parts = splitDraft(draft, { questions: partQuestions(2), groupKey: "key-a" });
  return { draft, second: parts[1]! };
}

const withImages = (draft: SessionDraft, images: SessionDraft["outcomes"][number]["images"]): SessionDraft => ({
  ...draft,
  outcomes: draft.outcomes.map((o, i) => (i === 21 ? { ...o, images } : o)),
});

afterEach(() => {
  for (const slot of ["hero", "icon", imageSlot("img-1"), imageSlot("img-2")] as const) setImageFile(slot, null);
});

describe("A member's deploy input", () => {
  it("takes the hero and icon the first member published over the files picked now", () => {
    const { draft, second } = split();
    setImageFile("hero", file("new-hero.jpg"));
    setImageFile(imageSlot("img-1"), file("portrait.jpg"));

    const sources = memberSources({
      part: second,
      images: { hero: "/ipfs/QmHero" },
      live: draft,
      lossAccepted: false,
    });

    expect(sources.images.hero).toBe("/ipfs/QmHero");
    expect(sources.images.icon).toBeUndefined();
  });

  it("offers the hero and icon picked now in place of published ones the gateway lost", () => {
    const { draft, second } = split();
    const hero = file("new-hero.jpg");
    const icon = file("new-icon.png");
    setImageFile("hero", hero);
    setImageFile("icon", icon);
    setImageFile(imageSlot("img-1"), file("portrait.jpg"));

    const sources = memberSources({
      part: second,
      images: { hero: "/ipfs/QmHero", icon: "/ipfs/QmIcon" },
      live: draft,
      lossAccepted: false,
    });

    expect(sources.images).toMatchObject({ hero: "/ipfs/QmHero", icon: "/ipfs/QmIcon", fallback: { hero, icon } });
  });

  it("takes the hero picked now while no member has published", () => {
    const { draft, second } = split();
    const hero = file("hero.jpg");
    setImageFile("hero", hero);
    setImageFile(imageSlot("img-1"), file("portrait.jpg"));

    expect(memberSources({ part: second, images: undefined, live: draft, lossAccepted: false }).images.hero).toBe(hero);
  });

  it("uses an image added again under a new id to the same outcome", () => {
    const { draft, second } = split();
    const readded = file("portrait-again.jpg");
    setImageFile(imageSlot("img-2"), readded);

    const sources = memberSources({
      part: second,
      images: { hero: "/ipfs/QmHero" },
      live: withImages(draft, [{ ...PORTRAIT, id: "img-2" }]),
      lossAccepted: false,
    });

    expect(sources.images.gallery).toEqual([{ outcomeIndex: 0, label: "Portrait", source: readded }]);
  });

  it("stops once on an outcome that lost images, then goes on without them when told to", () => {
    const { draft, second } = split();
    const live = withImages(draft, []);
    const args = { part: second, images: { hero: "/ipfs/QmHero" }, live };

    expect(() => memberSources({ ...args, lossAccepted: false })).toThrow(LostImagesError);
    expect(memberSources({ ...args, lossAccepted: true }).images.gallery).toEqual([]);
  });
});

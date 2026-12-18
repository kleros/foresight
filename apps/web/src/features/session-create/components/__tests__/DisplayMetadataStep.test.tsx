import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { draftAssessment } from "../../__tests__/support/drafts";
import { MAX_IMAGE_BLOCKS } from "../../flow/metadata";
import { useDraftStore } from "../../stores/draftStore";
import { getImageFile, imageSlot, setImageFile } from "../../stores/imageStore";
import { DisplayMetadataStep } from "../DisplayMetadataStep";

/**
 * A branch gallery keeps two stores in step by hand: the draft entry and the
 * bytes under its slot. These pin that neither half can be dropped alone.
 */

/** A PNG signature and IHDR chunk: enough for the image check to read a 2x2 image. */
const PNG_HEAD = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0,
  0, 0, 0, 0, 0, 0,
];
const poster = () => new File([new Uint8Array(PNG_HEAD)], "poster.png", { type: "image/png" });
/** A PNG whose header claims 9000 x 9000, past the 8192 px a side the image check allows. */
const hugePoster = () => {
  const bytes = new Uint8Array(PNG_HEAD);
  new DataView(bytes.buffer).setUint32(16, 9000);
  new DataView(bytes.buffer).setUint32(20, 9000);
  return new File([bytes], "huge.png", { type: "image/png" });
};

/** The step's file inputs, in screen order: icon, hero, then one per branch. */
const branchInput = (branch: number) => {
  const inputs = document.querySelectorAll<HTMLInputElement>("input[type='file']");
  const input = inputs[2 + branch];
  if (!input) throw new Error(`No uploader for branch ${branch} among ${inputs.length} inputs`);
  return input;
};

const outcomes = () => useDraftStore.getState().draft.outcomes;

beforeEach(() => {
  localStorage.clear();
  const { resetDraft, draft } = useDraftStore.getState();
  for (const image of draft.outcomes.flatMap((o) => o.images)) setImageFile(imageSlot(image.id), null);
  resetDraft();
  setImageFile("hero", null);
  setImageFile("icon", null);
  // jsdom has no object URLs; the thumbnails only need a stable string.
  URL.createObjectURL ??= vi.fn(() => "blob:test");
  URL.revokeObjectURL ??= vi.fn();
});

const renderStep = () => render(<DisplayMetadataStep assessment={draftAssessment()} active={false} />);

describe("DisplayMetadataStep branch galleries", () => {
  it("stores the picked file and drafts its entry on that branch alone", async () => {
    renderStep();

    await userEvent.upload(branchInput(1), poster());
    await waitFor(() => expect(outcomes()[1]?.images).toHaveLength(1));

    expect(outcomes()[0]?.images).toEqual([]);
    const [image] = outcomes()[1]?.images ?? [];
    expect(image?.fileName).toBe("poster.png");
    expect(getImageFile(imageSlot(image!.id))).toBeInstanceOf(File);
  });

  it("removes the entry and the bytes together", async () => {
    renderStep();
    await userEvent.upload(branchInput(0), poster());
    await waitFor(() => expect(outcomes()[0]?.images).toHaveLength(1));
    const [image] = outcomes()[0]?.images ?? [];

    await userEvent.click(screen.getByRole("button", { name: "Remove image 1 of outcome 1" }));

    expect(outcomes()[0]?.images).toEqual([]);
    expect(getImageFile(imageSlot(image!.id))).toBeUndefined();
  });

  it("withdraws a full branch's uploader, leaving the other branch its own", () => {
    const { addImage } = useDraftStore.getState();
    const first = outcomes()[0]!.id;
    for (let i = 0; i < MAX_IMAGE_BLOCKS; i++) addImage(first, { id: `g${i}`, title: "Titled", fileName: `g${i}.png` });

    renderStep();

    expect(document.querySelectorAll("input[type='file']")).toHaveLength(3);
    expect(screen.getByText(`All ${MAX_IMAGE_BLOCKS} image slots for this branch are used.`)).toBeInTheDocument();
  });

  it("marks an untitled image until it is titled", async () => {
    renderStep();
    await userEvent.upload(branchInput(0), poster());

    expect(await screen.findByText("Required. Shown with the image.")).toBeInTheDocument();

    await userEvent.type(screen.getByRole("textbox", { name: "Title for image 1 of outcome 1" }), "The poster");

    expect(screen.queryByText("Required. Shown with the image.")).not.toBeInTheDocument();
  });
});

describe("DisplayMetadataStep image check", () => {
  const ERROR = "huge.png could not be used. Images must be PNG or JPG, at most 8192 px a side.";

  it("states the limits in every uploader", () => {
    render(
      <DisplayMetadataStep
        assessment={draftAssessment()}
        active={false}
        restriction={{ maxSize: 2_097_152, allowedMimeTypes: ["image/png", "image/jpeg"] }}
      />,
    );

    // icon, hero, and one uploader per branch
    expect(screen.getAllByText(/PNG or JPG, up to 2\.0 MB, at most 8192 px a side\./)).toHaveLength(4);
  });

  it("refuses a branch image the check rejects, naming the file and the rule", async () => {
    renderStep();

    await userEvent.upload(branchInput(0), hugePoster());

    expect(await screen.findByText(ERROR)).toBeInTheDocument();
    expect(outcomes()[0]?.images).toEqual([]);
  });

  it("refuses a hero the check rejects, so the draft still has no hero and cannot deploy", async () => {
    renderStep();
    const hero = document.querySelectorAll<HTMLInputElement>("input[type='file']")[1]!;

    await userEvent.upload(hero, hugePoster());

    expect(await screen.findByText(ERROR)).toBeInTheDocument();
    expect(getImageFile("hero")).toBeUndefined();
    expect(useDraftStore.getState().draft.heroImageName).toBeNull();
  });

  it("clears the error once a usable file is picked", async () => {
    renderStep();
    const hero = document.querySelectorAll<HTMLInputElement>("input[type='file']")[1]!;
    await userEvent.upload(hero, hugePoster());
    await screen.findByText(ERROR);

    await userEvent.upload(hero, poster());

    await waitFor(() => expect(getImageFile("hero")?.name).toBe("poster.png"));
    expect(screen.queryByText(ERROR)).not.toBeInTheDocument();
  });
});

describe("DisplayMetadataStep drop zones", () => {
  /** The buttons each uploader puts in front of its file input: icon, hero, then one per branch. */
  const uploaderButtons = () =>
    [...document.querySelectorAll("input[type='file']")].map((input) => {
      let zone = input.parentElement;
      while (zone && !zone.querySelector("button, [role='button']")) zone = zone.parentElement;
      return [...(zone?.querySelectorAll("button, [role='button']") ?? [])];
    });

  it("names each zone after the image it takes", () => {
    renderStep();

    expect(screen.getByRole("button", { name: /icon/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /hero image/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /image.*outcome 1/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /image.*outcome 2/i })).toBeInTheDocument();
  });

  it("leaves the icon text out of every uploader button's name", () => {
    renderStep();

    const uploaders = uploaderButtons();
    expect(uploaders).toHaveLength(4);
    for (const button of uploaders.flat()) {
      expect(button).toHaveAccessibleName();
      expect(button).not.toHaveAccessibleName(/DropZone/);
    }
  });
});

describe("DisplayMetadataStep title on a blank draft", () => {
  const REQUIRED = "Required. The card has nothing to be called.";

  it("does not ask for a title before the field is left", () => {
    renderStep();

    expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
  });

  it("asks for a title once the field is left empty", async () => {
    renderStep();

    await userEvent.click(screen.getByRole("textbox", { name: "Session title" }));
    await userEvent.tab();

    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
  });
});

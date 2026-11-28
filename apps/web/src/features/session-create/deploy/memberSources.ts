import type { GroupImages } from "./groupDeploy";
import type { DeploySources } from "./orchestratedDriver";
import { toDeployInput, toMetadataInput } from "./toDeployInput";
import { getImageFile, imageSlot } from "../stores/imageStore";
import type { SessionDraft } from "../types/draft";
import type { SplitPart } from "../utils/splitDraft";

/** A member whose live outcomes hold fewer gallery images than its frozen part, until the loss is accepted. */
export class LostImagesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LostImagesError";
  }
}

/**
 * One member's deploy input. The text is the frozen part's; the shared images
 * are the ones earlier members published, or the files picked now once the
 * gateway no longer serves those; the gallery is the live draft's, the only
 * place a creator can re-add an image lost to a reload.
 */
export function memberSources(args: {
  part: SplitPart;
  images: GroupImages | undefined;
  live: SessionDraft;
  /** The creator was told about the lost images and chose to go on without them. */
  lossAccepted: boolean;
}): DeploySources {
  const { part, images, live } = args;
  const hero = images?.hero ?? getImageFile("hero");
  if (!hero) throw new Error("Pick a hero image before deploying.");

  const gallery = part.draft.outcomes.flatMap((outcome, outcomeIndex) => {
    const liveImages = live.outcomes.find((o) => o.id === outcome.id)?.images ?? outcome.images;
    if (liveImages.length < outcome.images.length && !args.lossAccepted) {
      throw new LostImagesError(
        `Session ${part.group.index + 1} has fewer images on "${outcome.label.trim()}" than when it was split. ` +
          "Add them again in step 3, or try again to deploy without them.",
      );
    }
    return liveImages.map((image) => {
      const source = getImageFile(imageSlot(image.id));
      if (!source) {
        throw new Error(`The image "${image.fileName}" did not survive the last reload. Re-add or remove it.`);
      }
      return { outcomeIndex, label: image.title, source };
    });
  });

  return {
    deploy: toDeployInput(part.draft),
    metadata: toMetadataInput(part.draft),
    images: {
      hero,
      icon: images ? images.icon : getImageFile("icon"),
      gallery,
      fallback: { hero: getImageFile("hero"), icon: getImageFile("icon") },
    },
  };
}

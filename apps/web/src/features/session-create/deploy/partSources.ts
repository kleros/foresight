import type { DeploySources } from "./orchestratedDriver";
import { toDeployInput, toMetadataInput } from "./toDeployInput";
import { getImageFile, imageSlot } from "../stores/imageStore";
import type { SplitPart } from "../utils/splitDraft";

/** One member's deploy input, with its files read from the image store as the partition is frozen. */
export function partSources(part: SplitPart): DeploySources {
  const hero = getImageFile("hero");
  if (!hero) throw new Error("Pick a hero image before deploying.");
  const gallery = part.draft.outcomes.flatMap((outcome, outcomeIndex) =>
    outcome.images.map((image) => {
      const source = getImageFile(imageSlot(image.id));
      if (!source)
        throw new Error(`The image "${image.fileName}" did not survive the last reload. Re-add or remove it.`);
      return { outcomeIndex, label: image.title, source };
    }),
  );
  return {
    deploy: toDeployInput(part.draft),
    metadata: toMetadataInput(part.draft),
    images: { hero, icon: getImageFile("icon"), gallery },
  };
}

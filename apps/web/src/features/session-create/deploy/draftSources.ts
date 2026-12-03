import type { DeploySources } from "./orchestratedDriver";
import { toDeployInput, toMetadataInput } from "./toDeployInput";
import { getImageFile, imageSlot } from "../stores/imageStore";
import type { SessionDraft } from "../types/draft";

/** A draft's deploy input, with the image files picked in this tab. Gallery indices are the draft's own. */
export function draftSources(draft: SessionDraft): DeploySources {
  const hero = getImageFile("hero");
  if (!hero) throw new Error("Pick a hero image before deploying.");
  const gallery = draft.outcomes.flatMap((outcome, outcomeIndex) =>
    outcome.images.map((image) => {
      const source = getImageFile(imageSlot(image.id));
      if (!source) {
        throw new Error(`The image "${image.fileName}" did not survive the last reload. Re-add or remove it.`);
      }
      return { outcomeIndex, label: image.title, source };
    }),
  );
  return {
    deploy: toDeployInput(draft),
    metadata: toMetadataInput(draft),
    images: { hero, icon: getImageFile("icon"), gallery },
  };
}

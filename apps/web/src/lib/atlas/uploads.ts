import { type IpfsProduct, Roles, type useAtlasProvider } from "@kleros/kleros-app";

import { checkDataImage, IMAGE_LIMITS } from "@/utils/imageGuard";

// Atlas accepts these but kleros-app 3.x does not export them; kleros-app passes both through as strings.
export const IPFS_PRODUCT = "Foresight" as IpfsProduct;

export const IMAGE_UPLOAD_ROLE = "foresight-image" as Roles;
export const DOCUMENT_UPLOAD_ROLE = "foresight-metadata" as Roles;

// kleros-app's `uploadFile` resolves each role Atlas lists through this object by name and
// rejects a role it cannot resolve. REVISIT WHEN: kleros-app's `Roles` has both names.
Object.assign(Roles, { ForesightImage: IMAGE_UPLOAD_ROLE, ForesightMetadata: DOCUMENT_UPLOAD_ROLE });

/** Atlas names a role by its `Roles` key, e.g. `ForesightImage`, and uploads take the value. */
const ROLE_BY_NAME = Roles as unknown as Record<string, Roles | undefined>;

type RoleRestrictions = ReturnType<typeof useAtlasProvider>["roleRestrictions"];

export type UploadRestriction = NonNullable<RoleRestrictions>[number]["restriction"];

export function uploadRestriction(restrictions: RoleRestrictions, role: Roles = IMAGE_UPLOAD_ROLE) {
  return restrictions?.find((entry) => ROLE_BY_NAME[entry.name] === role)?.restriction;
}

export function formatBytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Atlas accepts `image/*` wildcards; `FileUploader` needs concrete types, so
 * what a picker offers is narrowed to what the role actually allows.
 */
export function allowedOf(preferred: string[], restriction: UploadRestriction | undefined): string[] {
  if (!restriction) return preferred;
  return preferred.filter((type) =>
    restriction.allowedMimeTypes.some((allowed) =>
      allowed.endsWith("/*") ? type.startsWith(allowed.slice(0, -1)) : allowed === type,
    ),
  );
}

/** What every image uploader accepts, e.g. "PNG or JPG, up to 2.0 MB, at most 8192 px a side". */
export function imageLimitCopy(restriction: UploadRestriction | undefined): string {
  const size = restriction?.maxSize ? `, up to ${formatBytes(restriction.maxSize)}` : "";
  return `PNG or JPG${size}, at most ${IMAGE_LIMITS.maxSide} px a side`;
}

/** The Atlas size limit alone, which a picker can check before it accepts a file. */
export function imageSizeProblem(file: File, restriction: UploadRestriction | undefined): string | null {
  const maxSize = restriction?.maxSize;
  return maxSize && file.size > maxSize
    ? `${file.name} is ${formatBytes(file.size)}. The limit is ${formatBytes(maxSize)}.`
    : null;
}

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** The image guard's verdict per File, so the uploader and its preview decode the bytes once. */
const guardVerdicts = new WeakMap<File, Promise<boolean>>();

const passesImageGuard = (file: File): Promise<boolean> => {
  let verdict = guardVerdicts.get(file);
  if (!verdict) {
    verdict = (async () =>
      file.size <= IMAGE_LIMITS.maxBytes && checkDataImage(await readAsDataUrl(file)) !== null)().catch(() => false);
    guardVerdicts.set(file, verdict);
  }
  return verdict;
};

/**
 * Checks a picked image against the Atlas restriction, then the same byte check every viewer's page applies
 * once it is published. Returns the message to show, or null when the file can be used.
 */
export async function imageFileProblem(file: File, restriction?: UploadRestriction): Promise<string | null> {
  const size = imageSizeProblem(file, restriction);
  if (size) return size;
  return (await passesImageGuard(file))
    ? null
    : `${file.name} could not be used. Images must be ${imageLimitCopy(undefined)}.`;
}

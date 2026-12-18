import type { CheckedImage } from "@/hooks/useCheckedImage";

const ref = () => {};

/**
 * Stands in for `@/hooks/useCheckedImage` so sink tests make no network request:
 * `vi.mock("@/hooks/useCheckedImage", () => import("@/testing/checkedImage"))`.
 * A URL containing "unchecked" fails the check; any other URL passes as is.
 */
export const useCheckedImage = (url: string | null): CheckedImage & { ref: typeof ref } =>
  url && !url.includes("unchecked") ? { status: "ready", src: url, ref } : { status: "failed", ref };

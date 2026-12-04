"use client";

import { useCheckedImage, type CheckedImage } from "./useCheckedImage";

/** A bundled asset (an app-relative path) is shown as is; any other uri goes through the image check. */
export function useSessionImage(uri: string | null): CheckedImage & { ref: (element: Element | null) => void } {
  const bundled = uri && /^\/(?![/\\])/.test(uri) ? uri : null;
  const checked = useCheckedImage(bundled ? null : uri);
  return bundled ? { status: "ready", src: bundled, ref: checked.ref } : checked;
}

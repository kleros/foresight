"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { imageFileProblem } from "@/lib/atlas/uploads";

import { getImageFile, subscribeImages, type ImageSlot } from "../stores/imageStore";

/**
 * A blob url for a picked image that passes the image check, for as long as it is on screen.
 * @returns null during SSR, while the check runs, and whenever no file is picked or the check fails.
 */
export function useImageUrl(slot: ImageSlot): string | null {
  const file = useSyncExternalStore(
    subscribeImages,
    () => getImageFile(slot),
    () => undefined,
  );

  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    setUrl(null);
    if (!file) return;
    let active = true;
    let created: string | null = null;
    void imageFileProblem(file).then((problem) => {
      if (!active || problem) return;
      created = URL.createObjectURL(file);
      setUrl(created);
    });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [file]);

  return url;
}

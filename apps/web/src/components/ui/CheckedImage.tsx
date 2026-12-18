"use client";

import { useState, type ImgHTMLAttributes, type ReactNode } from "react";

import { useSessionImage } from "@/hooks/useSessionImage";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  uri: string | null;
  /** Shown when the check or the browser's decode fails. */
  fallback?: ReactNode;
};

/** Shows `uri` only after the image check accepts it; an empty box of the same classes holds its place meanwhile. */
export function CheckedImage({ uri, fallback = null, className, onError, ...img }: Props) {
  const image = useSessionImage(uri);
  const src = image.status === "ready" ? image.src : null;
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);

  if (image.status === "failed" || (src && src === brokenSrc)) return <>{fallback}</>;
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a checked gateway URL or blob: copy, which next/image cannot load
      <img
        {...img}
        className={className}
        src={src}
        onError={(event) => {
          setBrokenSrc(src);
          onError?.(event);
        }}
      />
    );
  }
  return <span ref={image.ref} className={className} style={{ display: "inline-block" }} aria-hidden />;
}

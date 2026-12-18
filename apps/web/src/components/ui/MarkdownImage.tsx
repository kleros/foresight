"use client";

import { useEffect, useMemo, useState } from "react";

import { openExternalUrl } from "@/utils/externalLink";
import { checkDataImage, toGatewayUrl } from "@/utils/imageGuard";

import { useCheckedImage } from "@/hooks/useCheckedImage";

const PLACEHOLDER =
  "border-fs-border text-fs-text-secondary rounded-xs inline-flex flex-wrap items-center gap-2 border border-dashed px-3 py-2 wrap-anywhere";
const LINK = "text-fs-accent cursor-pointer underline focus-visible:outline-fs-accent focus-visible:outline-2";

const httpsUrl = (value: unknown): string | null => {
  if (typeof value !== "string" || !/^https:\/\//i.test(value.trim())) return null;
  try {
    const url = new URL(value.trim());
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
};

/** Shows a markdown image after the image check. A failed image becomes a placeholder with a link. */
export function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  const gatewayUrl = toGatewayUrl(src);
  const dataUrl = useMemo(
    () => (!gatewayUrl && src?.startsWith("data:") ? checkDataImage(src) : null),
    [gatewayUrl, src],
  );
  const externalUrl = gatewayUrl || dataUrl ? null : httpsUrl(src);
  const image = useCheckedImage(gatewayUrl ?? externalUrl);
  const shown = dataUrl ?? (image.status === "ready" ? image.src : null);
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  useEffect(() => setBrokenSrc(null), [src]);

  if (shown && shown !== brokenSrc) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a checked gateway URL, blob: copy or data: image
      <img
        className="max-h-[600px] max-w-full object-contain"
        src={shown}
        alt={alt ?? ""}
        onError={() => setBrokenSrc(shown)}
      />
    );
  }

  const target = gatewayUrl ?? externalUrl;
  if (!target) return alt ? <span className={PLACEHOLDER}>{alt}</span> : null;
  if (image.status === "loading") {
    return (
      <span ref={image.ref} role="status" className={PLACEHOLDER}>
        {alt}
      </span>
    );
  }
  return (
    <span ref={image.ref} className={PLACEHOLDER}>
      Image could not be shown
      {gatewayUrl ? (
        <a href={gatewayUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
          {alt || gatewayUrl}
        </a>
      ) : (
        <button
          type="button"
          className={LINK}
          onClick={(event) => {
            event.stopPropagation();
            openExternalUrl(target);
          }}
        >
          {`${alt ? `${alt}, ` : ""}open on ${new URL(target).host}`}
        </button>
      )}
    </span>
  );
}

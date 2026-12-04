import { useState } from "react";

import type { DisplayBlock } from "@foresight/session-metadata";

import { Markdown } from "@/components/ui/Markdown";

import { useSessionImage } from "@/hooks/useSessionImage";

/** The creator's extra content: markdown passages and captioned images. */
export function DisplayBlocks({ blocks }: { blocks: DisplayBlock[] }) {
  if (blocks.length === 0) return null;
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      {blocks.map((block, index) =>
        block.type === "markdown" ? (
          <div key={index} className="flex flex-col gap-1.5">
            {block.label ? <h4 className="text-fs-text-primary text-sm font-semibold">{block.label}</h4> : null}
            <Markdown>{block.body}</Markdown>
          </div>
        ) : (
          <FigureBlock key={index} url={block.url} label={block.label} />
        ),
      )}
    </div>
  );
}

/** A captioned image; one that fails to load goes with its caption rather than leaving the caption alone. */
function FigureBlock({ url, label }: { url: string; label: string }) {
  const image = useSessionImage(url);
  const [failed, setFailed] = useState(false);
  if (failed || image.status === "failed") return null;
  return (
    <figure ref={image.ref} className="flex flex-col gap-1.5">
      {/* The caption below carries the label, so the image stays silent to a screen reader. */}
      {image.status === "ready" ? (
        // eslint-disable-next-line @next/next/no-img-element -- a checked gateway URL or blob: copy, which next/image cannot load
        <img
          className="rounded-fs max-h-80 max-w-full self-start object-contain"
          src={image.src}
          alt=""
          onError={() => setFailed(true)}
        />
      ) : null}
      <figcaption className="type-caption text-fs-text-secondary">{label}</figcaption>
    </figure>
  );
}

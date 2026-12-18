import clsx from "clsx";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";

import { openExternalUrl } from "@/utils/externalLink";
import { toGatewayUrl } from "@/utils/imageGuard";
import { unescapeNewlines } from "@/utils/markdown";

import { MarkdownImage } from "./MarkdownImage";

const MAX_LINK_CHARS = 2048;

const hasCredentials = (url: string) => {
  try {
    const { username, password } = new URL(url);
    return Boolean(username || password);
  } catch {
    return true;
  }
};

/** Image sources pass through raw: MarkdownImage only ever renders what the image check returns. */
const urlTransform = (url: string, key: string): string => {
  if (key === "src") return url;
  if (url.length > MAX_LINK_CHARS) return "";
  const gateway = toGatewayUrl(url);
  if (gateway) return gateway;
  const safe = defaultUrlTransform(url);
  if (/^mailto:/i.test(safe)) return safe;
  return /^https:/i.test(safe) && !hasCredentials(safe) ? safe : "";
};

const LINK = "text-fs-accent underline";

const components: Components = {
  a: ({ href, children }) => {
    if (!href) return <span>{children}</span>;
    const link = toGatewayUrl(href) ?? (/^mailto:/i.test(href) ? href : null);
    if (link) {
      return (
        <a href={link} target="_blank" rel="noopener noreferrer" className={LINK}>
          {children}
        </a>
      );
    }
    return (
      <button
        type="button"
        onClick={() => openExternalUrl(href)}
        className={clsx(LINK, "cursor-pointer focus-visible:outline-fs-accent focus-visible:outline-2")}
      >
        {children}
      </button>
    );
  },
  img: ({ src, alt }) => <MarkdownImage src={typeof src === "string" ? src : undefined} alt={alt} />,
};

const PROSE = [
  "text-fs-text-primary flex flex-col gap-2 text-sm",
  "[&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold",
  "[&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1 [&_ul]:pl-5",
  "[&_ol]:flex [&_ol]:list-decimal [&_ol]:flex-col [&_ol]:gap-1 [&_ol]:pl-5",
  "[&_code]:bg-fs-surface-tint [&_code]:rounded-xs [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em]",
  "[&_pre]:bg-fs-surface-tint [&_pre]:rounded-fs [&_pre]:overflow-x-auto [&_pre]:p-3",
  "[&_blockquote]:border-fs-border [&_blockquote]:text-fs-text-secondary [&_blockquote]:border-l-2 [&_blockquote]:pl-3",
  "[&_hr]:border-fs-border",
  "[&_a]:break-words",
].join(" ");

export function Markdown({ children, className }: { children: string; className?: string }) {
  if (typeof children !== "string") return null;
  return (
    <div className={clsx(PROSE, className)}>
      <ReactMarkdown remarkPlugins={[remarkBreaks]} urlTransform={urlTransform} components={components}>
        {unescapeNewlines(children)}
      </ReactMarkdown>
    </div>
  );
}

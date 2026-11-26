import type { SessionMetadataDocument } from "@foresight/session-metadata";
import { S, createEffect } from "envio";

import { tryFetchIpfsFile } from ".";

const markdownBlock = S.schema({
  type: "markdown" as const,
  label: S.optional(S.string),
  body: S.string,
});

const imageBlock = S.schema({
  type: "image" as const,
  label: S.string,
  url: S.string,
});

const blocks = S.array(S.union([markdownBlock, imageBlock]));

const childOutput = S.schema({
  outcomeIndex: S.int32,
  displayName: S.string,
  color: S.string,
  blocks,
});

const sessionOutput = S.schema({
  title: S.string,
  description: S.string,
  heroImage: S.string,
  icon: S.optional(S.string),
  itemName: S.string,
  itemNamePlural: S.string,
  blocks,
});

/** A group key is part of the indexed ids of SessionGroup and Session.group, which PostgreSQL bounds in bytes. */
export const GROUP_KEY_MAX_BYTES = 64;

const groupKey = S.refine(S.string, (key, s) => {
  if (Buffer.byteLength(key, "utf8") > GROUP_KEY_MAX_BYTES) s.fail(`group key is over ${GROUP_KEY_MAX_BYTES} bytes`);
});

const groupOutput = S.schema({
  key: groupKey,
  title: S.string,
  index: S.int32,
  count: S.int32,
});

const documentOutput = S.schema({
  schemaVersion: 1 as const,
  session: sessionOutput,
  children: S.array(childOutput),
  group: S.optional(groupOutput),
});

const parseDocument = (document: unknown) => S.parseOrThrow(document, documentOutput);

/**
 * Compile-time drift guard: it fails if the schema's output stops satisfying
 * the shared document type. `S.optional` keeps an absent group as an own `undefined` key, dropped here.
 */
export const parseSessionMetadata = (document: unknown): SessionMetadataDocument => {
  const { group, ...parsed } = parseDocument(document);

  return group === undefined ? parsed : { ...parsed, group };
};

export const fetchSessionMetadata = createEffect(
  {
    name: "fetchSessionMetadata",
    /** `session` and `attempt` give each session's refetch its own cache entry, since a failed fetch is cached as null. */
    input: { path: S.string, session: S.string, attempt: S.int32 },
    output: S.union([documentOutput, null]),
    cache: true,
    rateLimit: false,
  },
  async ({ input, context }) => {
    try {
      const document = await tryFetchIpfsFile(input.path, context);

      return parseDocument(document);
    } catch (error) {
      context.log.error(`Session metadata could not be resolved for ${input.path}: ${String(error)}`);

      return null;
    }
  },
);

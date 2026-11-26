export const SCHEMA_VERSION = 1;

/**
 * Two parsers gate this union: the indexer refuses a document carrying a type it does not know,
 * and the web drops unknown blocks on read (features/sessions displayBlocks). A new member must reach both.
 */
export type DisplayBlock =
  | {
      type: "markdown";
      label?: string;
      body: string;
    }
  | {
      type: "image";
      label: string;
      /** An ipfs uri or a gateway path. */
      url: string;
    };

/** Display entry for one child market, keyed by its parent outcome index. */
export type ChildDisplay = {
  outcomeIndex: number;
  displayName: string;
  color: string;
  blocks: DisplayBlock[];
};

/** Session-level display fields. */
export type SessionDisplay = {
  title: string;
  description: string;
  heroImage: string;
  icon?: string;
  itemName: string;
  itemNamePlural: string;
  blocks: DisplayBlock[];
};

/**
 * One session's place in a group of sessions shown as one market. The indexer keys the group by
 * deployer and `key`; `count` is the creator's claim only, never checked against the members found.
 */
export type SessionGroupRef = {
  /** At most 64 bytes of UTF-8; the indexer refuses a document with a longer key. */
  key: string;
  title: string;
  index: number;
  count: number;
};

export type SessionMetadataDocument = {
  schemaVersion: typeof SCHEMA_VERSION;
  session: SessionDisplay;
  children: ChildDisplay[];
  group?: SessionGroupRef;
};

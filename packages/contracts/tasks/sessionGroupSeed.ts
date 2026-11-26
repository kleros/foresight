import type { SessionMetadataDocument } from "@foresight/session-metadata";

export type SessionGroupRef = { key: string; index: number };

export type GroupMemberDocument = SessionMetadataDocument & { group: SessionGroupRef };

/** Parses `--sizes 5,10,4`; undefined when the flag is absent. */
export function parseSizes(_raw: string | undefined): number[] | undefined {
  throw new Error("not implemented");
}

/** One metadata document per size, all sharing one group key, indexed in list order. */
export function buildGroupDocuments(_sizes: readonly number[]): GroupMemberDocument[] {
  throw new Error("not implemented");
}

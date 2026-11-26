import type { SessionGroupRef, SessionMetadataDocument } from "@foresight/session-metadata";

export type GroupMemberDocument = SessionMetadataDocument & { group: SessionGroupRef };

const COLORS = ["#7e1bd4", "#009aff", "#00c42b", "#ff9900"] as const;

/** @returns the session sizes in `--sizes` order, or undefined when the flag is absent. */
export function parseSizes(raw: string | undefined): number[] | undefined {
  if (raw === undefined) return undefined;
  const sizes = raw.split(",").map((part) => (/^\d+$/.test(part.trim()) ? Number(part) : NaN));
  if (sizes.length === 0 || sizes.some((size) => !Number.isInteger(size) || size < 2)) {
    throw new Error(`--sizes must be a comma-separated list of integers >= 2, got '${raw}'`);
  }
  return sizes;
}

export const outcomeLabels = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `Movie ${index + 1}`);

/** One metadata document per size, all sharing `key`, indexed in list order. */
export function buildGroupDocuments(
  sizes: readonly number[],
  key: string = `group-${Date.now().toString(36)}`,
): GroupMemberDocument[] {
  return sizes.map((size, index) => ({
    schemaVersion: 1,
    session: {
      title: `Group ${key}, session ${index}`,
      description: `Session ${index} of ${sizes.length} in group ${key}.`,
      heroImage: "",
      itemName: "Movie",
      itemNamePlural: "Movies",
      blocks: [],
    },
    children: outcomeLabels(size).map((displayName, outcomeIndex) => ({
      outcomeIndex,
      displayName,
      color: COLORS[outcomeIndex % COLORS.length] ?? COLORS[0],
      blocks: [],
    })),
    group: { key, title: `Group ${key}`, index, count: sizes.length },
  }));
}

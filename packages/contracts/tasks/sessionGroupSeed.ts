import type { SessionGroupRef, SessionMetadataDocument } from "@foresight/session-metadata";

export type GroupMemberDocument = SessionMetadataDocument & { group: SessionGroupRef };

export const GROUP_TITLE = "Harbour Film Festival 2027";

export const CHILD_QUESTION_PREFIX = "What score will the festival audience give";

const STRANDS = ["Main competition", "Documentaries", "Debut features", "Animation", "Late-night", "Retrospective"];

const ADJECTIVES = ["Quiet", "Long", "Paper", "Salt", "Glass", "Northern", "Last", "Hollow"];
const NOUNS = ["Harbour", "Summer", "Lanterns", "Orchard", "Tide", "Signal", "Winter", "Garden"];

/** The app's own branch colour sequence (apps/web/src/utils/branchColor.ts), legible on both themes. */
const COLORS = [
  "#a351f1",
  "#937a0c",
  "#0c8996",
  "#ea1395",
  "#358e0b",
  "#686bf3",
  "#dd4812",
  "#0b8e54",
  "#ce1ced",
  "#72830b",
  "#117fd3",
  "#ed245b",
  "#0c8f0e",
  "#8c5ef2",
  "#ad6d0e",
  "#0b8b7d",
  "#e112bb",
  "#4e8b0b",
  "#4d73f1",
  "#ed2e21",
  "#0c8e3a",
  "#b343f0",
  "#867e0b",
  "#0e86a9",
] as const;

/** @returns the session sizes in `--sizes` order, or undefined when the flag is absent. */
export function parseSizes(raw: string | undefined): number[] | undefined {
  if (raw === undefined) return undefined;
  const sizes = raw.split(",").map((part) => (/^\d+$/.test(part.trim()) ? Number(part) : NaN));
  if (sizes.length === 0 || sizes.some((size) => !Number.isInteger(size) || size < 2)) {
    throw new Error(`--sizes must be a comma-separated list of integers >= 2, got '${raw}'`);
  }
  return sizes;
}

/** A film title unique across the group for the first 64 events. */
const filmTitle = (index: number): string => {
  const base = `The ${ADJECTIVES[index % ADJECTIVES.length]} ${NOUNS[Math.floor(index / ADJECTIVES.length) % NOUNS.length]}`;
  const round = Math.floor(index / (ADJECTIVES.length * NOUNS.length));
  return round === 0 ? base : `${base} ${round + 1}`;
};

const strandOf = (index: number): string => {
  const round = Math.floor(index / STRANDS.length);
  return `${STRANDS[index % STRANDS.length]!}${round === 0 ? "" : ` ${round + 1}`}`;
};

/** The question member `index` asks, also its parent market's name. */
export const memberQuestion = (index: number): string =>
  `Which films in the ${strandOf(index).toLowerCase()} strand will the jury shortlist?`;

/** Each member's event labels, numbered across the whole group so no two members share one. */
export function groupOutcomeLabels(sizes: readonly number[]): string[][] {
  let next = 0;
  return sizes.map((size) => Array.from({ length: size }, () => filmTitle(next++)));
}

/** One metadata document per size, all sharing `key`, indexed in list order. */
export function buildGroupDocuments(
  sizes: readonly number[],
  key: string = `group-${Date.now().toString(36)}`,
): GroupMemberDocument[] {
  const labels = groupOutcomeLabels(sizes);
  let color = 0;
  return sizes.map((_, index) => ({
    schemaVersion: 1,
    session: {
      title: strandOf(index),
      description:
        "The Harbour Film Festival runs from 18 to 28 February 2027. " +
        `Its jury names the ${strandOf(index).toLowerCase()} shortlist on 1 March, and the festival audience scores each film from 0 to 100.`,
      heroImage: "",
      itemName: "Film",
      itemNamePlural: "Films",
      blocks: [],
    },
    children: labels[index]!.map((displayName, outcomeIndex) => ({
      outcomeIndex,
      displayName,
      color: COLORS[color++ % COLORS.length]!,
      blocks: [],
    })),
    group: { key, title: GROUP_TITLE, index, count: sizes.length },
  }));
}

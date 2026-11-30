const sentences = (text: string) => text.trim().split(/(?<=[.!?])\s+/);

/**
 * The members' descriptions split into the leading sentences every member shares and what remains of each.
 * @returns `shared` null where the members share no leading sentence; `own` in member order, null where empty.
 */
export function splitDescriptions(descriptions: readonly (string | null)[]): {
  shared: string | null;
  own: (string | null)[];
} {
  const split = descriptions.map((description) => (description?.trim() ? sentences(description) : []));
  const [first = [], ...rest] = split;
  let common = 0;
  // one member has nothing to share with, and a fully shared description is no member's own
  if (split.length > 1) {
    while (common < first.length && rest.every((each) => each[common] === first[common])) common++;
  }
  return {
    shared: common > 0 ? first.slice(0, common).join(" ") : null,
    own: split.map((each) => (each.length > common ? each.slice(common).join(" ") : null)),
  };
}

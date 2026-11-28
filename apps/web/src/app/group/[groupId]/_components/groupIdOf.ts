/** Next hands a dynamic segment over percent-encoded once more, so it is decoded once; null where it is malformed. */
export function groupIdOf(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

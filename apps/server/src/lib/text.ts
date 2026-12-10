/**
 * Shared text normalisation for matching and URL fingerprints. Case, accents,
 * punctuation and spacing are noise when comparing human-written job text.
 */
export function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function tokenize(value: string): string[] {
  const normalised = normalizeText(value);
  return normalised ? normalised.split(" ") : [];
}

export function tokenSet(value: string): Set<string> {
  return new Set(tokenize(value));
}

/** Whole-phrase containment, so "go" never matches "google". */
export function containsPhrase(haystack: string, needle: string): boolean {
  const normalisedNeedle = normalizeText(needle);
  if (!normalisedNeedle) return false;
  return ` ${normalizeText(haystack)} `.includes(` ${normalisedNeedle} `);
}

/** Jaccard similarity over normalised tokens; 0 when both sides are empty. */
export function jaccard(left: Iterable<string>, right: Iterable<string>): number {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

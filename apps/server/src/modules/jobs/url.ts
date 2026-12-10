import { createHash } from "node:crypto";
import { badRequest } from "../../lib/errors.js";

/**
 * Query parameters that identify a campaign rather than a requisition. These
 * are dropped before dedupe so the same posting shared with different tracking
 * links is one job. ATS identity parameters (gh_jid, token, for, jobId) are
 * deliberately not on this list.
 */
const TRACKING_KEYS = new Set([
  "gclid",
  "dclid",
  "fbclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "ref",
  "ref_src",
  "referrer",
  "source",
  "src",
  "trk",
  "trkinfo",
  "trackingid",
  "tracking_id",
  "gh_src",
  "lever-source",
  "lever-origin",
  "_hsenc",
  "_hsmi",
  "hsctatracking",
  "spm",
  "scid",
]);

const TRACKING_PREFIXES = [/^utm_/i];

function isTrackingParameter(key: string): boolean {
  const lower = key.toLowerCase();
  return TRACKING_KEYS.has(lower) || TRACKING_PREFIXES.some((prefix) => prefix.test(lower));
}

/**
 * Lowercases scheme/host, removes the fragment and tracking parameters, sorts
 * the remaining query parameters, collapses duplicate slashes and strips a
 * trailing slash. Throws a 400 for anything that is not an http(s) URL.
 */
export function canonicalizeUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw badRequest("Job URL is not valid");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw badRequest("Job URL must use http or https");
  }

  const parameters = [...parsed.searchParams.entries()]
    .filter(([key]) => !isTrackingParameter(key))
    .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey === rightKey
        ? leftValue.localeCompare(rightValue)
        : leftKey.localeCompare(rightKey),
    );

  const search = new URLSearchParams();
  for (const [key, value] of parameters) search.append(key, value);

  const collapsed = parsed.pathname.replace(/\/{2,}/g, "/");
  const pathname = collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : "/";
  const query = search.toString();

  return `${parsed.origin}${pathname}${query ? `?${query}` : ""}`;
}

/** Case, punctuation, accents and spacing are noise when comparing job text. */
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

export interface FingerprintInput {
  company: string;
  title: string;
  location?: string | null;
}

export function fingerprintJob(input: FingerprintInput): string {
  const key = [
    normalizeText(input.company),
    normalizeText(input.title),
    normalizeText(input.location ?? ""),
  ].join("|");
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Company + title without location. Used only to surface possible duplicates
 * when the same role appears in more than one place.
 */
export function companyTitleKey(input: { company: string; title: string }): string {
  return `${normalizeText(input.company)}|${normalizeText(input.title)}`;
}

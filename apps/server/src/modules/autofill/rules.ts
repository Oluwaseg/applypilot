import { CANDIDATE_FIELDS, type CandidateField } from "@applypilot/constants";
import type { ResumeProfile } from "@applypilot/validators";
import { containsPhrase, jaccard, normalizeText, tokenize } from "../../lib/text.js";

export type CandidateValues = Record<CandidateField, string>;

interface Rule {
  field: CandidateField;
  aliases: string[];
  negatives?: string[];
}

/**
 * Explicit aliases only. Fuzzy matching is token overlap, never edit distance,
 * so "email" cannot drift into "female" or a company name into a person name.
 */
const RULES: Rule[] = [
  {
    field: "firstName",
    aliases: ["first name", "given name", "firstname", "fname", "given-name", "first"],
    negatives: ["last", "family", "company", "employer", "school", "university"],
  },
  {
    field: "lastName",
    aliases: ["last name", "family name", "surname", "lastname", "lname", "family-name", "last"],
    negatives: ["first", "given", "company", "employer", "school", "university"],
  },
  {
    field: "fullName",
    aliases: ["full name", "name", "your name", "legal name", "candidate name", "fullname"],
    negatives: [
      "company",
      "employer",
      "organization",
      "school",
      "university",
      "user",
      "file",
      "first",
      "last",
      "middle",
    ],
  },
  {
    field: "email",
    aliases: ["email", "email address", "e-mail", "e-mail address", "emailaddress"],
    negatives: ["confirm", "confirm email", "alternate"],
  },
  { field: "phone", aliases: ["phone", "phone number", "mobile", "mobile number", "telephone", "tel"] },
  {
    field: "location",
    aliases: ["location", "city", "current location", "where are you located", "address", "locality", "address-level2"],
    negatives: [
      "company location",
      "job location",
      "office location",
      "relocation",
      "country",
      "authorized",
      "authorization",
      "eligible to work",
      "sponsorship",
      "visa",
    ],
  },
  {
    field: "country",
    aliases: [
      "country",
      "country of residence",
      "country region",
      "nation",
    ],
    negatives: ["country code", "phone country", "company country", "citizenship"],
  },
  { field: "linkedin", aliases: ["linkedin", "linkedin profile", "linkedin url", "linkedin.com"] },
  { field: "github", aliases: ["github", "github profile", "github url", "github.com"] },
  {
    field: "portfolio",
    aliases: ["portfolio", "website", "personal website", "personal site", "url", "web site"],
    negatives: ["linkedin", "github", "company website"],
  },
  {
    field: "workAuthorization",
    aliases: [
      "authorization",
      "work authorization",
      "authorized to work",
      "authorized eligible to work",
      "eligible to work",
      "legally authorized",
      "visa status",
      "visa sponsorship",
      "sponsorship",
      "require sponsorship",
      "work permit",
    ],
  },
  { field: "summary", aliases: ["summary", "professional summary", "about you", "bio", "profile"] },
  {
    field: "currentCompany",
    aliases: ["current company", "employer", "company", "organization", "current employer"],
    negatives: ["job", "position", "role", "website", "url", "location"],
  },
  {
    field: "currentTitle",
    aliases: ["current title", "job title", "current role", "position", "title"],
    negatives: ["company", "employer"],
  },
  {
    field: "yearsExperience",
    aliases: ["years of experience", "years experience", "total experience", "experience years", "years in"],
  },
];

const AUTOCOMPLETE: Record<string, CandidateField> = {
  "given-name": "firstName",
  "family-name": "lastName",
  name: "fullName",
  email: "email",
  tel: "phone",
  organization: "currentCompany",
  "organization-title": "currentTitle",
  "address-level2": "location",
  locality: "location",
  url: "portfolio",
};

const NORMALISED_RULES = RULES.map((rule) => ({
  ...rule,
  aliases: rule.aliases.map((alias) => normalizeText(alias)).filter(Boolean),
  negatives: (rule.negatives ?? []).map((term) => normalizeText(term)).filter(Boolean),
}));

function linkValue(profile: ResumeProfile, kind: "linkedin" | "github"): string {
  return (
    profile.identity.links.find((link) => normalizeText(link.label).includes(kind))?.url ?? ""
  );
}

const US_STATE_NAMES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut",
  "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa",
  "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan",
  "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire",
  "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio",
  "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota",
  "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia",
  "wisconsin", "wyoming", "district of columbia",
];
const US_STATE_ABBREVIATIONS = new Set([
  "al", "ak", "az", "ar", "ca", "co", "ct", "de", "fl", "ga", "hi", "id", "il", "in",
  "ia", "ks", "ky", "la", "me", "md", "ma", "mi", "mn", "ms", "mo", "mt", "ne", "nv",
  "nh", "nj", "nm", "ny", "nc", "nd", "oh", "ok", "or", "pa", "ri", "sc", "sd", "tn",
  "tx", "ut", "vt", "va", "wa", "wv", "wi", "wy", "dc",
]);

function inferCountry(location: string): string {
  const normalised = normalizeText(location);
  if (!normalised) return "";
  if (containsPhrase(normalised, "united states") || containsPhrase(normalised, "usa")) {
    return "United States";
  }
  const tokens = tokenize(normalised);
  if (tokens.some((token) => US_STATE_ABBREVIATIONS.has(token))) return "United States";
  if (US_STATE_NAMES.some((name) => containsPhrase(normalised, name))) return "United States";

  const countries: Array<[string, string]> = [
    ["canada", "Canada"],
    ["mexico", "Mexico"],
    ["united kingdom", "United Kingdom"],
    ["uk", "United Kingdom"],
    ["india", "India"],
    ["australia", "Australia"],
    ["germany", "Germany"],
    ["france", "France"],
    ["philippines", "Philippines"],
    ["nigeria", "Nigeria"],
    ["pakistan", "Pakistan"],
    ["brazil", "Brazil"],
    ["ireland", "Ireland"],
    ["spain", "Spain"],
    ["netherlands", "Netherlands"],
    ["poland", "Poland"],
    ["singapore", "Singapore"],
    ["japan", "Japan"],
    ["china", "China"],
    ["south africa", "South Africa"],
  ];
  for (const [needle, label] of countries) {
    if (containsPhrase(normalised, needle)) return label;
  }
  return "";
}

export function resolveCandidateValues(profile: ResumeProfile): CandidateValues {
  const currentRole =
    profile.experience.find((role) => role.isCurrent) ?? profile.experience[0] ?? null;
  const values: CandidateValues = {
    firstName: profile.identity.firstName,
    lastName: profile.identity.lastName,
    fullName:
      profile.identity.fullName ||
      [profile.identity.firstName, profile.identity.lastName].filter(Boolean).join(" "),
    email: profile.identity.email,
    phone: profile.identity.phone ?? "",
    location: profile.identity.location ?? "",
    country: inferCountry(profile.identity.location ?? ""),
    linkedin: linkValue(profile, "linkedin"),
    github: linkValue(profile, "github"),
    portfolio:
      profile.identity.links.find(
        (link) => !/linkedin|github/i.test(link.label),
      )?.url ?? "",
    workAuthorization: profile.identity.workAuthorization ?? "",
    summary: profile.summary,
    currentCompany: currentRole?.company ?? "",
    currentTitle: currentRole?.title ?? "",
    yearsExperience:
      profile.derived.totalYears > 0 ? String(Math.round(profile.derived.totalYears)) : "",
  };
  for (const key of CANDIDATE_FIELDS) {
    values[key] = values[key].trim();
  }
  return values;
}

/** The text a human would use to label this field, in priority order. */
export function fieldText(field: {
  label: string;
  ariaLabel: string;
  placeholder: string;
  name: string;
  id: string;
}): string {
  return [field.label, field.ariaLabel, field.placeholder, field.name, field.id]
    .filter(Boolean)
    .join(" | ");
}

export function questionText(field: {
  label: string;
  ariaLabel: string;
  placeholder: string;
  name: string;
}): string {
  return field.label || field.ariaLabel || field.placeholder || field.name;
}

export interface RuleMatch {
  field: CandidateField;
  score: number;
  ambiguous: boolean;
}

/**
 * Scores exact > token > fuzzy. The caller treats equal top scores as
 * ambiguous instead of picking one silently.
 */
export function matchFieldRule(field: {
  label: string;
  ariaLabel: string;
  placeholder: string;
  name: string;
  id: string;
  autocomplete: string;
}): RuleMatch | null {
  const segments = [
    field.label,
    field.ariaLabel,
    field.placeholder,
    field.name,
    field.id,
  ]
    .map((segment) => normalizeText(segment))
    .filter(Boolean);
  const combined = segments.join(" ");
  const autocomplete = normalizeText(field.autocomplete.split(" ").pop() ?? "");

  const matches: RuleMatch[] = [];

  for (const rule of NORMALISED_RULES) {
    if (rule.negatives.some((term) => containsPhrase(combined, term))) continue;

    let best = 0;
    const autoField = AUTOCOMPLETE[autocomplete];
    if (autoField === rule.field) best = 3;

    for (const alias of rule.aliases) {
      if (segments.some((segment) => segment === alias)) {
        best = Math.max(best, 3);
        continue;
      }
      if (alias.length >= 2 && containsPhrase(combined, alias)) {
        best = Math.max(best, 2);
        continue;
      }
      for (const segment of segments) {
        if (tokenize(alias).length >= 2 && jaccard(tokenize(segment), tokenize(alias)) >= 0.8) {
          best = Math.max(best, 1);
        }
      }
    }

    if (best > 0) matches.push({ field: rule.field, score: best, ambiguous: false });
  }

  if (matches.length === 0) return null;
  matches.sort((left, right) => right.score - left.score || left.field.localeCompare(right.field));
  const top = matches[0]!;
  const ambiguous = matches.length > 1 && matches[1]!.score === top.score;
  return { ...top, ambiguous };
}

const OPTION_STATE_ALIASES: Record<string, string> = {
  al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california",
  co: "colorado", ct: "connecticut", de: "delaware", fl: "florida", ga: "georgia",
  hi: "hawaii", id: "idaho", il: "illinois", in: "indiana", ia: "iowa", ks: "kansas",
  ky: "kentucky", la: "louisiana", me: "maine", md: "maryland", ma: "massachusetts",
  mi: "michigan", mn: "minnesota", ms: "mississippi", mo: "missouri", mt: "montana",
  ne: "nebraska", nv: "nevada", nh: "new hampshire", nj: "new jersey", nm: "new mexico",
  ny: "new york", nc: "north carolina", nd: "north dakota", oh: "ohio", ok: "oklahoma",
  or: "oregon", pa: "pennsylvania", ri: "rhode island", sc: "south carolina",
  sd: "south dakota", tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont",
  va: "virginia", wa: "washington", wv: "west virginia", wi: "wisconsin", wy: "wyoming",
  dc: "district of columbia", us: "united states", usa: "united states", uk: "united kingdom",
  // Saved EEO answers say "Male"/"Female"; many forms list "Man"/"Woman".
  male: "man", female: "woman",
};

function canonicalOptionPhrase(value: string): string {
  const normalised = normalizeText(value);
  if (!normalised) return "";
  return normalised
    .split(" ")
    .map((token) => OPTION_STATE_ALIASES[token] ?? token)
    .join(" ");
}

function tokenSubset(small: string[], large: string[]): boolean {
  if (small.length === 0 || small.length > large.length) return false;
  const counts = new Map<string, number>();
  for (const token of large) counts.set(token, (counts.get(token) ?? 0) + 1);
  for (const token of small) {
    const left = counts.get(token) ?? 0;
    if (left <= 0) return false;
    counts.set(token, left - 1);
  }
  return true;
}

function scoreOption(
  option: { value: string; label: string },
  wantedRaw: string,
): number {
  const wanted = normalizeText(wantedRaw);
  if (!wanted) return 0;
  const wantedCanonical = canonicalOptionPhrase(wantedRaw);
  const labelCanonical = canonicalOptionPhrase(option.label);
  const valueCanonical = canonicalOptionPhrase(option.value);
  if (labelCanonical === wantedCanonical || valueCanonical === wantedCanonical) return 100;

  if (/^(true|yes|1|on|checked)$/.test(wanted) && /^(yes|true)$/.test(normalizeText(option.label))) {
    return 98;
  }
  if (/^(false|no|0|off)$/.test(wanted) && /^(no|false)$/.test(normalizeText(option.label))) {
    return 98;
  }

  const wantedTokens = wantedCanonical.split(" ").filter(Boolean);
  for (const [candidate, value] of [
    [labelCanonical, 85],
    [valueCanonical, 82],
  ] as const) {
    if (!candidate) continue;
    const tokens = candidate.split(" ").filter(Boolean);
    if (tokenSubset(wantedTokens, tokens)) {
      return value + Math.round((wantedTokens.length / Math.max(tokens.length, 1)) * 10);
    }
    if (tokenSubset(tokens, wantedTokens)) {
      return value - 2 + Math.round((tokens.length / Math.max(wantedTokens.length, 1)) * 10);
    }
  }

  const optionTokens = new Set(labelCanonical.split(" ").filter(Boolean));
  const hits = wantedTokens.filter((token) => optionTokens.has(token)).length;
  if (hits > 0) return 20 + Math.round((hits / Math.max(wantedTokens.length, 1)) * 30);
  return 0;
}

/** Resolves a free-text answer against a select/radio option list. */
export function resolveOption(
  options: Array<{ value: string; label: string }>,
  answer: string,
  strict = false,
): string | null {
  const trimmed = answer.trim();
  if (!trimmed) return null;
  // Custom comboboxes may load their options lazily; keep the value so the
  // content script can type it and select the matching option live.
  if (options.length === 0) return trimmed;

  const minimum = strict ? 95 : 60;
  const ranked = options
    .map((option) => ({ option, score: scoreOption(option, trimmed) }))
    .filter((entry) => entry.score >= minimum)
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.option.label.length - right.option.label.length ||
        left.option.value.localeCompare(right.option.value),
    );
  return ranked[0]?.option.value ?? null;
}

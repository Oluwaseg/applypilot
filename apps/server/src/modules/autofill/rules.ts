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
    negatives: ["company location", "job location", "office location", "relocation", "country"],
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
      "legally authorized",
      "visa status",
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

/** Resolves a free-text answer against a select/radio option list. */
export function resolveOption(
  options: Array<{ value: string; label: string }>,
  answer: string,
): string | null {
  const wanted = normalizeText(answer);
  if (!wanted) return null;
  const exact = options.filter(
    (option) =>
      normalizeText(option.value) === wanted || normalizeText(option.label) === wanted,
  );
  if (exact.length === 1) return exact[0]!.value;
  const contains = options.filter((option) => {
    const label = normalizeText(option.label);
    return label.length > 1 && (label.includes(wanted) || wanted.includes(label));
  });
  return contains.length === 1 ? contains[0]!.value : null;
}

import type { Job } from "@prisma/client";
import type { JobRequirementsInput, RequirementItemInput } from "@applypilot/validators";
import { normalizeText } from "../../lib/text.js";
import {
  categoryLabel,
  matchCategory,
  matchSkills,
  type SkillCategory,
  type SkillDefinition,
} from "./vocabulary.js";

type Section = "must" | "nice" | "responsibilities" | "other";

function toItem(skill: SkillDefinition): RequirementItemInput {
  return { label: skill.label, category: skill.category, aliases: [...skill.aliases] };
}

/** Headings are short lines; a long paragraph is body text even if it says "requirements". */
function detectHeading(line: string): Section | null {
  const clean = line
    .replace(/^[\s#*•·\-–—]+/, "")
    .replace(/[:：]\s*$/, "")
    .trim()
    .toLowerCase();
  if (!clean || clean.length > 80) return null;
  if (/^(nice to have|preferred|bonus|plus|desired|good to have)/.test(clean)) return "nice";
  if (/(responsibilities|what you.?ll do|duties|day to day|the role)/.test(clean) && clean.length <= 60) {
    return "responsibilities";
  }
  if (
    /(requirements|qualifications|must have|must-have|what you.?ll need|minimum|basic qualifications|required skills|skills)/.test(
      clean,
    )
  ) {
    return "must";
  }
  return null;
}

function uniqueItems(items: RequirementItemInput[], limit: number): RequirementItemInput[] {
  const seen = new Set<string>();
  const result: RequirementItemInput[] = [];
  for (const item of items) {
    const key = normalizeText(item.label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}

function detectSeniority(title: string): string | null {
  const normalised = ` ${normalizeText(title)} `;
  const levels: Array<[string, string]> = [
    ["principal", "Principal"],
    ["staff", "Staff"],
    ["senior", "Senior"],
    ["sr", "Senior"],
    ["lead", "Lead"],
    ["mid", "Mid-level"],
    ["junior", "Junior"],
    ["entry", "Entry-level"],
  ];
  for (const [token, label] of levels) {
    if (normalised.includes(` ${token} `)) return label;
  }
  return null;
}

function detectMinYears(text: string): number | null {
  const matches = [...text.matchAll(/(\d{1,2})\s*(?:\+|plus)?\s*(?:years|yrs)/gi)];
  if (matches.length === 0) return null;
  const values = matches
    .map((match) => Number.parseInt(match[1] ?? "", 10))
    .filter((value) => Number.isFinite(value) && value >= 0 && value <= 40);
  if (values.length === 0) return null;
  return Math.max(...values);
}

function pickDomain(items: RequirementItemInput[], title: string): string {
  const counts = new Map<SkillCategory, number>();
  for (const item of items) {
    const category = matchCategory(item.category) ?? matchCategory(item.label);
    if (!category) continue;
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((left, right) => {
    if (right[1] !== left[1]) return right[1] - left[1];
    return left[0].localeCompare(right[0]);
  });
  const best = ranked[0]?.[0] ?? matchCategory(title);
  return best ? categoryLabel(best) : "";
}

function cleanBullet(line: string): string {
  return line
    .replace(/^[\s*•·\-–—]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Rules-only requirement extraction. It is deliberately simple and stable:
 * section headings decide must vs nice, and the shared vocabulary decides what
 * counts as a skill. No model, no randomness.
 */
export function extractRequirementsWithRules(job: Job): JobRequirementsInput {
  const lines = job.descriptionText
    .split(/\n+/)
    .map((line) => line.replace(/\u00a0/g, " ").trim())
    .filter(Boolean);

  let section: Section = "other";
  const must = new Map<string, RequirementItemInput>();
  const nice = new Map<string, RequirementItemInput>();
  const other = new Map<string, RequirementItemInput>();
  const responsibilityLines: string[] = [];
  const bulletLines: string[] = [];

  const add = (bucket: Map<string, RequirementItemInput>, skill: SkillDefinition): void => {
    bucket.set(skill.key, toItem(skill));
  };

  for (const line of lines) {
    const heading = detectHeading(line);
    if (heading) section = heading;

    if (section === "responsibilities" && !heading) {
      const bullet = cleanBullet(line);
      if (bullet.length >= 20 && bullet.length <= 300) responsibilityLines.push(bullet);
    }
    if (/^[\s*•·\-–—]+/.test(line)) {
      const bullet = cleanBullet(line);
      if (bullet.length >= 30 && bullet.length <= 240) bulletLines.push(bullet);
    }

    for (const skill of matchSkills(line)) {
      if (section === "nice") add(nice, skill);
      else if (section === "must") add(must, skill);
      else if (section === "other") add(other, skill);
    }
  }

  // A job with headings but no explicit must section still needs a must list.
  if (must.size === 0) {
    for (const [key, item] of other) must.set(key, item);
    if (must.size === 0) {
      for (const [key, item] of nice) must.set(key, item);
    }
  }
  if (must.size === 0) {
    const titleCategory = matchCategory(job.title);
    if (titleCategory) {
      must.set(titleCategory, {
        label: categoryLabel(titleCategory),
        category: titleCategory,
        aliases: [],
      });
    }
  }

  // Other-section skills are useful signal, but only after must is populated.
  const mustKeys = new Set(must.keys());
  for (const [key, item] of other) {
    if (!mustKeys.has(key) && !nice.has(key)) nice.set(key, item);
  }
  for (const key of mustKeys) nice.delete(key);

  const mustHave = uniqueItems([...must.values()], 15);
  const niceToHave = uniqueItems([...nice.values()], 10);
  const allItems = [...mustHave, ...niceToHave];

  return {
    title: job.title,
    company: job.company,
    seniority: detectSeniority(job.title),
    minYears: detectMinYears(job.descriptionText),
    domain: pickDomain(allItems, job.title),
    mustHave,
    niceToHave,
    responsibilities: (responsibilityLines.length > 0 ? responsibilityLines : bulletLines).slice(0, 8),
    keywords: [...new Set(allItems.map((item) => item.label))].slice(0, 50),
  };
}

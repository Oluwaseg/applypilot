import type { JobRequirementsInput, RequirementItemInput } from "@applypilot/validators";
import type {
  MatchBand,
  MatchComponentsDto,
  RequirementItemDto,
  ResumeMatchDto,
} from "@applypilot/shared-types";
import { jaccard } from "../../lib/text.js";
import { matchCategory, matchSkill, type ResumeEvidence } from "./vocabulary.js";

export const STRONG_THRESHOLD = 80;
export const POSSIBLE_THRESHOLD = 60;

const WEIGHTS = {
  mustCoverage: 0.5,
  niceCoverage: 0.2,
  roleAlignment: 0.2,
  yearsFit: 0.1,
} as const;

type Verdict = "matched" | "missing" | "unknown";

function toDto(item: RequirementItemInput): RequirementItemDto {
  return { label: item.label, category: item.category, aliases: [...item.aliases] };
}

/**
 * A requirement is matched only through declared vocabulary. Anything outside
 * the vocabulary is `unknown`, never `missing`, so a degree or a soft skill
 * cannot silently punish an otherwise strong resume.
 */
function judge(item: RequirementItemInput, evidence: ResumeEvidence): Verdict {
  const skill = matchSkill(item.label) ?? item.aliases.map(matchSkill).find(Boolean) ?? null;
  if (skill) return evidence.skillKeys.has(skill.key) ? "matched" : "missing";

  // Only an explicit category can confirm a category-level requirement. Mapping
  // arbitrary label text would turn "Active security clearance" into a Security
  // hit and wrongly mark it missing on every resume.
  const category = item.category ? matchCategory(item.category) : null;
  if (category) return evidence.categories.has(category) ? "matched" : "missing";

  return "unknown";
}

function coverage(
  required: RequirementItemInput[],
  evidence: ResumeEvidence,
): { coverage: number; matched: RequirementItemDto[]; missing: RequirementItemDto[]; unknown: RequirementItemDto[] } {
  const matched: RequirementItemDto[] = [];
  const missing: RequirementItemDto[] = [];
  const unknown: RequirementItemDto[] = [];

  for (const item of required) {
    const verdict = judge(item, evidence);
    if (verdict === "matched") matched.push(toDto(item));
    else if (verdict === "missing") missing.push(toDto(item));
    else unknown.push(toDto(item));
  }

  const denominator = matched.length + missing.length;
  return {
    coverage: denominator === 0 ? 1 : matched.length / denominator,
    matched,
    missing,
    unknown,
  };
}

function yearsFit(minYears: number | null, totalYears: number): number {
  if (minYears === null || minYears <= 0) return 1;
  if (totalYears >= minYears) return 1;
  if (totalYears >= minYears - 2) return 0.5;
  return 0;
}

function bandFor(score: number): MatchBand {
  if (score >= STRONG_THRESHOLD) return "STRONG";
  if (score >= POSSIBLE_THRESHOLD) return "POSSIBLE";
  return "WEAK";
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function scoreResume(
  evidence: ResumeEvidence,
  requirements: JobRequirementsInput,
): ResumeMatchDto {
  const must = coverage(requirements.mustHave, evidence);
  const nice = coverage(requirements.niceToHave, evidence);

  const jobTitleTokens = requirements.title
    .split(/[^a-zA-Z0-9+#.]+/)
    .map((token) => token.toLowerCase())
    .filter(Boolean);
  const roleAlignment = jaccard(jobTitleTokens, evidence.roleTokens);
  const fit = yearsFit(requirements.minYears ?? null, evidence.totalYears);

  const score = round(
    100 *
      (WEIGHTS.mustCoverage * must.coverage +
        WEIGHTS.niceCoverage * nice.coverage +
        WEIGHTS.roleAlignment * roleAlignment +
        WEIGHTS.yearsFit * fit),
    1,
  );

  const components: MatchComponentsDto = {
    mustCoverage: round(must.coverage, 3),
    niceCoverage: round(nice.coverage, 3),
    roleAlignment: round(roleAlignment, 3),
    yearsFit: round(fit, 3),
  };

  const rationale: string[] = [];
  const mustTotal = must.matched.length + must.missing.length;
  if (mustTotal > 0) {
    rationale.push(`Covers ${must.matched.length} of ${mustTotal} must-have requirements`);
  } else {
    rationale.push("No must-have requirements could be scored");
  }
  if (must.missing.length > 0) {
    rationale.push(`Missing: ${must.missing.map((item) => item.label).join(", ")}`);
  }
  if (must.unknown.length > 0) {
    rationale.push(
      `Cannot confirm: ${must.unknown.map((item) => item.label).join(", ")}`,
    );
  }
  if (nice.matched.length > 0) {
    rationale.push(`Also matches: ${nice.matched.map((item) => item.label).join(", ")}`);
  }
  if (requirements.minYears != null && requirements.minYears > 0) {
    rationale.push(
      fit === 1
        ? `Experience (${round(evidence.totalYears, 1)}y) meets the ${requirements.minYears}y minimum`
        : `Experience (${round(evidence.totalYears, 1)}y) is below the ${requirements.minYears}y minimum`,
    );
  }
  rationale.push(`Role alignment ${Math.round(roleAlignment * 100)}%`);

  return {
    documentId: evidence.documentId,
    baseName: evidence.baseName,
    score,
    band: bandFor(score),
    components,
    matched: [...must.matched, ...nice.matched],
    missing: [...must.missing, ...nice.missing],
    unknown: [...must.unknown, ...nice.unknown],
    rationale,
  };
}

/** Sorts by score desc, then document id, so repeated runs are identical. */
export function rankResumes(
  evidences: ResumeEvidence[],
  requirements: JobRequirementsInput,
): ResumeMatchDto[] {
  return evidences
    .map((evidence) => scoreResume(evidence, requirements))
    .sort((left, right) =>
      right.score !== left.score
        ? right.score - left.score
        : left.documentId.localeCompare(right.documentId),
    );
}

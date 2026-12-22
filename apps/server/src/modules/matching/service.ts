import type { Job, JobMatchRun, JobRequirements as JobRequirementsRow } from "@prisma/client";
import type {
  JobRequirementsDto,
  JobRequirementsInput,
  RequirementMode,
  RequirementSource,
  ResumeMatchDto,
  MatchRunDto,
  SelectionSource,
} from "@applypilot/shared-types";
import { prisma } from "../../db/prisma.js";
import { ApiError, badRequest, notFound } from "../../lib/errors.js";
import { cleanupMissingTailoredDocuments, listDocuments } from "../documents/service.js";
import { extractRequirementsWithAi } from "./ai.js";
import { extractRequirementsWithRules } from "./rules.js";
import { buildResumeEvidence, type ResumeEvidence } from "./vocabulary.js";
import { rankResumes } from "./scorer.js";

function parseRequirements(row: JobRequirementsRow): JobRequirementsInput {
  return JSON.parse(row.json) as JobRequirementsInput;
}

function toRequirementsDto(row: JobRequirementsRow): JobRequirementsDto {
  const json = parseRequirements(row);
  return {
    jobId: row.jobId,
    title: json.title,
    company: json.company,
    seniority: json.seniority ?? null,
    minYears: json.minYears ?? null,
    domain: json.domain,
    mustHave: json.mustHave,
    niceToHave: json.niceToHave,
    responsibilities: json.responsibilities,
    keywords: json.keywords,
    source: row.source as RequirementSource,
    model: row.model,
    fallbackReason: row.fallbackReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function safeReason(error: unknown): string {
  if (error instanceof Error) {
    // Router errors are short and safe; never include prompts or page text.
    if (error.name === "AbortError") return "AI request timed out";
    return error.message.slice(0, 200);
  }
  return "AI request failed";
}

async function loadJob(workspaceId: string, jobId: string): Promise<Job> {
  const job = await prisma.job.findFirst({ where: { id: jobId, workspaceId } });
  if (!job) throw notFound("Job not found");
  return job;
}

async function aiEnabled(workspaceId: string): Promise<boolean> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  return settings?.aiEnabled ?? true;
}

async function saveRequirements(
  workspaceId: string,
  jobId: string,
  json: JobRequirementsInput,
  source: RequirementSource,
  model: string,
  fallbackReason: string | null,
): Promise<JobRequirementsDto> {
  const row = await prisma.jobRequirements.upsert({
    where: { jobId },
    create: {
      workspaceId,
      jobId,
      json: JSON.stringify(json),
      source,
      model,
      fallbackReason,
    },
    update: {
      json: JSON.stringify(json),
      source,
      model,
      fallbackReason,
    },
  });
  return toRequirementsDto(row);
}

/**
 * Requirements are cached per job. `auto` uses AI when the workspace allows it
 * and falls back to rules on any failure; `rules` and `ai` are explicit and the
 * AI path surfaces its failure rather than silently degrading.
 */
export async function getRequirements(
  workspaceId: string,
  jobId: string,
  mode: RequirementMode = "auto",
  refresh = false,
): Promise<JobRequirementsDto> {
  const job = await loadJob(workspaceId, jobId);

  if (!refresh) {
    const cached = await prisma.jobRequirements.findUnique({ where: { jobId } });
    if (cached && (mode === "auto" || cached.source === mode)) {
      return toRequirementsDto(cached);
    }
  }

  if (mode === "rules") {
    return saveRequirements(
      workspaceId,
      jobId,
      extractRequirementsWithRules(job),
      "rules",
      "rules",
      null,
    );
  }

  if (mode === "ai") {
    try {
      const result = await extractRequirementsWithAi(job);
      return saveRequirements(workspaceId, jobId, result.requirements, "ai", result.model, null);
    } catch (error) {
      throw new ApiError(
        502,
        "AI_UNAVAILABLE",
        `Requirement extraction failed: ${safeReason(error)}`,
      );
    }
  }

  if (!(await aiEnabled(workspaceId))) {
    return saveRequirements(
      workspaceId,
      jobId,
      extractRequirementsWithRules(job),
      "rules",
      "rules",
      "AI is disabled for this workspace",
    );
  }

  try {
    const result = await extractRequirementsWithAi(job);
    return saveRequirements(workspaceId, jobId, result.requirements, "ai", result.model, null);
  } catch (error) {
    return saveRequirements(
      workspaceId,
      jobId,
      extractRequirementsWithRules(job),
      "rules",
      "rules",
      safeReason(error),
    );
  }
}

async function loadEvidence(workspaceId: string): Promise<ResumeEvidence[]> {
  const documents = await listDocuments(workspaceId);
  return documents
    .filter((document) => document.profile !== null)
    .map((document) =>
      buildResumeEvidence(document.id, document.baseName, document.profile!),
    );
}

function toMatchRunDto(row: JobMatchRun): MatchRunDto {
  const results = JSON.parse(row.resultsJson) as ResumeMatchDto[];
  return {
    id: row.id,
    jobId: row.jobId,
    requirementsSource: row.requirementsSource as RequirementSource,
    results,
    bestDocumentId: results[0]?.documentId ?? null,
    selectedDocumentId: row.selectedDocumentId,
    selectionSource: (row.selectionSource as SelectionSource | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function runMatch(workspaceId: string, jobId: string): Promise<MatchRunDto> {
  await loadJob(workspaceId, jobId);
  await cleanupMissingTailoredDocuments(workspaceId);
  const requirements = await getRequirements(workspaceId, jobId, "auto", false);
  const [evidences, requirementRow] = await Promise.all([
    loadEvidence(workspaceId),
    prisma.jobRequirements.findUnique({ where: { jobId } }),
  ]);

  const results = rankResumes(
    evidences,
    {
      ...requirements,
      mustHave: requirements.mustHave,
    },
  );

  const row = await prisma.jobMatchRun.create({
    data: {
      workspaceId,
      jobId,
      resultsJson: JSON.stringify(results),
      requirementsSource: requirementRow?.source ?? requirements.source,
    },
  });
  return toMatchRunDto(row);
}

export async function getLatestMatch(
  workspaceId: string,
  jobId: string,
): Promise<MatchRunDto | null> {
  await loadJob(workspaceId, jobId);
  await cleanupMissingTailoredDocuments(workspaceId);
  const row = await prisma.jobMatchRun.findFirst({
    where: { workspaceId, jobId },
    orderBy: { createdAt: "desc" },
  });
  if (!row) return null;
  const run = toMatchRunDto(row);
  // Hide results for resumes that were deleted from the folder or from
  // tailored/ after the run was saved.
  const existing = await prisma.document.findMany({
    where: { workspaceId },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((document) => document.id));
  const results = run.results.filter((result) => existingIds.has(result.documentId));
  const selectedDocumentId =
    run.selectedDocumentId && existingIds.has(run.selectedDocumentId)
      ? run.selectedDocumentId
      : null;
  return {
    ...run,
    results,
    bestDocumentId: results[0]?.documentId ?? null,
    selectedDocumentId,
    selectionSource: selectedDocumentId ? run.selectionSource : null,
  };
}

export async function selectDocument(
  workspaceId: string,
  jobId: string,
  documentId: string,
): Promise<MatchRunDto> {
  await loadJob(workspaceId, jobId);
  const document = await prisma.document.findFirst({ where: { id: documentId, workspaceId } });
  if (!document) throw notFound("Document not found");

  const latest = await prisma.jobMatchRun.findFirst({
    where: { workspaceId, jobId },
    orderBy: { createdAt: "desc" },
  });
  if (!latest) throw badRequest("Run a match before selecting a resume");

  const results = JSON.parse(latest.resultsJson) as ResumeMatchDto[];
  if (!results.some((result) => result.documentId === documentId)) {
    throw badRequest("That resume was not part of the latest match run");
  }

  const bestDocumentId = results[0]?.documentId ?? null;
  const updated = await prisma.jobMatchRun.update({
    where: { id: latest.id },
    data: {
      selectedDocumentId: documentId,
      selectionSource: documentId === bestDocumentId ? "suggested" : "manual",
    },
  });
  return toMatchRunDto(updated);
}

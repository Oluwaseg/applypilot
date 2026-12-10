import type { Job } from "@prisma/client";
import type { CaptureJobInput, JobSource } from "@applypilot/validators";
import type {
  DuplicateMatch,
  JobCaptureResultDto,
  JobDto,
} from "@applypilot/shared-types";
import { prisma } from "../../db/prisma.js";
import { notFound } from "../../lib/errors.js";
import { canonicalizeUrl, companyTitleKey, fingerprintJob } from "./url.js";

function toJobDto(job: Job): JobDto {
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    employmentType: job.employmentType,
    url: job.url,
    canonicalUrl: job.canonicalUrl,
    externalJobId: job.externalJobId,
    source: job.source as JobSource,
    descriptionText: job.descriptionText,
    fingerprint: job.fingerprint,
    capturedAt: job.capturedAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

/**
 * Keeps the richer description if a later capture is thinner, and never wipes
 * a known location or ATS id with an empty one.
 */
function mergeCaptured(
  job: Job,
  input: CaptureJobInput,
  canonicalUrl: string,
  externalJobId: string | null,
  matchedBy: DuplicateMatch | null,
) {
  // A fingerprint hit means a different URL represented the same posting;
  // keep the link the user captured first rather than churning it.
  const keepExistingUrl = matchedBy === "fingerprint";
  const conflictingExternalId =
    job.externalJobId !== null &&
    externalJobId !== null &&
    job.externalJobId !== externalJobId;
  const location = input.location ?? job.location;
  return {
    title: input.title,
    company: input.company,
    location,
    employmentType: input.employmentType ?? job.employmentType,
    url: keepExistingUrl ? job.url : input.url,
    canonicalUrl: keepExistingUrl ? job.canonicalUrl : canonicalUrl,
    externalJobId: conflictingExternalId
      ? job.externalJobId
      : (externalJobId ?? job.externalJobId),
    source: input.source,
    descriptionText:
      input.descriptionText.length >= job.descriptionText.length
        ? input.descriptionText
        : job.descriptionText,
    fingerprint: fingerprintJob({ company: input.company, title: input.title, location }),
  };
}

/**
 * Dedupe precedence is external ID → canonical URL → fingerprint. A possible
 * duplicate (same company + title, different location) is returned for the
 * popup to show but is never blocked.
 */
export async function captureJob(
  workspaceId: string,
  input: CaptureJobInput,
): Promise<JobCaptureResultDto> {
  const canonicalUrl = canonicalizeUrl(input.url);
  const externalJobId = input.externalJobId?.trim() || null;
  const fingerprint = fingerprintJob(input);

  let existing: Job | null = null;
  let matchedBy: DuplicateMatch | null = null;

  if (externalJobId) {
    existing = await prisma.job.findFirst({ where: { workspaceId, externalJobId } });
    if (existing) matchedBy = "externalJobId";
  }

  if (!existing) {
    existing = await prisma.job.findFirst({ where: { workspaceId, canonicalUrl } });
    if (existing) matchedBy = "canonicalUrl";
  }

  if (!existing) {
    // Same company/title/location at two different requisition IDs is a
    // different posting. Only fall back to fingerprint when the IDs do not
    // conflict (or one side has no ID).
    existing = await prisma.job.findFirst({
      where: {
        workspaceId,
        fingerprint,
        ...(externalJobId
          ? { OR: [{ externalJobId: null }, { externalJobId }] }
          : {}),
      },
    });
    if (existing) matchedBy = "fingerprint";
  }

  if (existing) {
    const updated = await prisma.job.update({
      where: { id: existing.id },
      data: mergeCaptured(existing, input, canonicalUrl, externalJobId, matchedBy),
    });
    return {
      job: toJobDto(updated),
      duplicate: true,
      matchedBy,
      possibleDuplicates: [],
    };
  }

  const candidates = await prisma.job.findMany({
    where: { workspaceId },
    orderBy: { capturedAt: "desc" },
    take: 200,
  });
  const key = companyTitleKey(input);
  const possibleDuplicates = candidates
    .filter((candidate) => companyTitleKey(candidate) === key)
    .slice(0, 5)
    .map(toJobDto);

  const created = await prisma.job.create({
    data: {
      workspaceId,
      title: input.title,
      company: input.company,
      location: input.location ?? null,
      employmentType: input.employmentType ?? null,
      url: input.url,
      canonicalUrl,
      externalJobId,
      source: input.source,
      descriptionText: input.descriptionText,
      fingerprint,
    },
  });

  return {
    job: toJobDto(created),
    duplicate: false,
    matchedBy: null,
    possibleDuplicates,
  };
}

export async function listJobs(workspaceId: string, limit = 50): Promise<JobDto[]> {
  const jobs = await prisma.job.findMany({
    where: { workspaceId },
    orderBy: { capturedAt: "desc" },
    take: limit,
  });
  return jobs.map(toJobDto);
}

export async function getJob(workspaceId: string, id: string): Promise<JobDto> {
  const job = await prisma.job.findFirst({ where: { id, workspaceId } });
  if (!job) throw notFound("Job not found");
  return toJobDto(job);
}

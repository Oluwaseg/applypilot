import { prisma } from "../../db/prisma.js";
import { notFound } from "../../lib/errors.js";
import type { ApplicationDto } from "@applypilot/shared-types";

function toDto(row: {
  id: string;
  jobId: string;
  documentId: string | null;
  status: string;
  appliedAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ApplicationDto {
  return {
    id: row.id,
    jobId: row.jobId,
    documentId: row.documentId,
    status: row.status,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getApplication(workspaceId: string, jobId: string): Promise<ApplicationDto | null> {
  const row = await prisma.application.findUnique({
    where: { workspaceId_jobId: { workspaceId, jobId } },
  });
  return row ? toDto(row) : null;
}

export async function upsertApplication(
  workspaceId: string,
  jobId: string,
  input: {
    status?: string;
    documentId?: string | null;
    appliedAt?: string | null;
    notes?: string | null;
  },
): Promise<ApplicationDto> {
  const job = await prisma.job.findFirst({ where: { id: jobId, workspaceId } });
  if (!job) throw notFound("Job not found");

  const existing = await prisma.application.findUnique({
    where: { workspaceId_jobId: { workspaceId, jobId } },
  });
  const status = input.status ?? existing?.status ?? "SAVED";
  const appliedAt =
    input.appliedAt !== undefined
      ? input.appliedAt
        ? new Date(input.appliedAt)
        : null
      : status === "APPLIED"
        ? existing?.appliedAt ?? new Date()
        : existing?.appliedAt ?? null;
  const data = {
    status,
    documentId:
      input.documentId !== undefined ? input.documentId : existing?.documentId ?? null,
    appliedAt,
    notes: input.notes !== undefined ? input.notes : existing?.notes ?? null,
  };

  const row = await prisma.application.upsert({
    where: { workspaceId_jobId: { workspaceId, jobId } },
    create: { workspaceId, jobId, ...data },
    update: data,
  });
  return toDto(row);
}

export async function listApplications(workspaceId: string): Promise<ApplicationDto[]> {
  const rows = await prisma.application.findMany({
    where: { workspaceId },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map(toDto);
}

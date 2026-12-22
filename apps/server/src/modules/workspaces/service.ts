import type { RegisterWorkspaceResponse, WorkspaceDto } from "@applypilot/shared-types";
import { prisma } from "../../db/prisma.js";
import type { SavedAnswers } from "@applypilot/validators";
import { assertDirectory } from "../../lib/directory.js";
import { hashToken, hashesMatch } from "../../lib/token.js";
import { badRequest, unauthorized } from "../../lib/errors.js";
import { toWorkspaceDto } from "./dto.js";
import { captureJob } from "../jobs/service.js";
import { upsertApplication } from "../applications/service.js";

/**
 * Registers the workspace for a Chrome profile. Idempotent: the same token
 * returns the same workspace, so a reinstall or a retry cannot duplicate it.
 */
export async function registerWorkspace(
  token: string,
  name: string,
): Promise<RegisterWorkspaceResponse> {
  const tokenHash = hashToken(token);

  const existing = await prisma.workspace.findUnique({
    where: { tokenHash },
    include: { settings: true },
  });

  if (existing) {
    if (!hashesMatch(existing.tokenHash, tokenHash)) {
      throw unauthorized();
    }
    if (existing.archivedAt) {
      throw badRequest("Workspace is archived");
    }
    return { created: false, workspace: toWorkspaceDto(existing) };
  }

  const created = await prisma.workspace.create({
    data: {
      name,
      tokenHash,
      settings: { create: {} },
    },
    include: { settings: true },
  });

  return { created: true, workspace: toWorkspaceDto(created) };
}

/** Stores a validated absolute folder as this workspace's resume source. */
export async function setRootPath(workspaceId: string, rootPath: string): Promise<WorkspaceDto> {
  const resolved = await assertDirectory(rootPath);
  const updated = await prisma.workspace.update({
    where: { id: workspaceId },
    data: { rootPath: resolved },
    include: { settings: true },
  });
  return toWorkspaceDto(updated);
}

const EMPTY_ANSWERS: SavedAnswers = {
  salaryExpectation: "",
  gender: "",
  hispanicLatino: "",
  raceEthnicity: "",
  veteranStatus: "",
  sexualOrientation: "",
  transgender: "",
  disability: "",
  website: "",
  coverLetter: "",
};

function parseAnswers(raw: string | null | undefined): SavedAnswers {
  if (!raw) return { ...EMPTY_ANSWERS };
  try {
    const value = JSON.parse(raw) as Partial<SavedAnswers>;
    return {
      salaryExpectation: typeof value.salaryExpectation === "string" ? value.salaryExpectation : "",
      gender: typeof value.gender === "string" ? value.gender : "",
      hispanicLatino: typeof value.hispanicLatino === "string" ? value.hispanicLatino : "",
      raceEthnicity: typeof value.raceEthnicity === "string" ? value.raceEthnicity : "",
      veteranStatus: typeof value.veteranStatus === "string" ? value.veteranStatus : "",
      sexualOrientation:
        typeof value.sexualOrientation === "string" ? value.sexualOrientation : "",
      transgender: typeof value.transgender === "string" ? value.transgender : "",
      disability: typeof value.disability === "string" ? value.disability : "",
      website: typeof value.website === "string" ? value.website : "",
      coverLetter: typeof value.coverLetter === "string" ? value.coverLetter : "",
    };
  } catch {
    return { ...EMPTY_ANSWERS };
  }
}

interface AnswerSetContainer {
  activeSet: string;
  sets: Record<string, SavedAnswers>;
}

function emptyContainer(): AnswerSetContainer {
  return { activeSet: "default", sets: { default: { ...EMPTY_ANSWERS } } };
}

function parseAnswerSets(raw: string | null | undefined): AnswerSetContainer {
  if (!raw) return emptyContainer();
  try {
    const value = JSON.parse(raw) as unknown;
    if (
      value &&
      typeof value === "object" &&
      "sets" in (value as Record<string, unknown>) &&
      "activeSet" in (value as Record<string, unknown>)
    ) {
      const container = value as AnswerSetContainer;
      const sets: Record<string, SavedAnswers> = {};
      for (const [name, answers] of Object.entries(container.sets ?? {})) {
        sets[name] = {
          ...EMPTY_ANSWERS,
          ...(answers && typeof answers === "object" ? answers : {}),
        } as SavedAnswers;
      }
      if (Object.keys(sets).length === 0) sets.default = { ...EMPTY_ANSWERS };
      const activeSet =
        typeof container.activeSet === "string" && sets[container.activeSet]
          ? container.activeSet
          : (Object.keys(sets)[0] ?? "default");
      return { activeSet, sets };
    }
    // Legacy single-set data: wrap it as the default set.
    const legacy = parseAnswers(raw);
    return { activeSet: "default", sets: { default: legacy } };
  } catch {
    return emptyContainer();
  }
}

export async function getSavedAnswers(workspaceId: string): Promise<SavedAnswers> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  const container = parseAnswerSets(settings?.answersJson);
  return container.sets[container.activeSet] ?? { ...EMPTY_ANSWERS };
}

export async function listAnswerSets(workspaceId: string): Promise<{ activeSet: string; sets: string[] }> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  const container = parseAnswerSets(settings?.answersJson);
  return { activeSet: container.activeSet, sets: Object.keys(container.sets) };
}

export async function setActiveAnswerSet(workspaceId: string, name: string): Promise<{ activeSet: string; sets: string[] }> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  const container = parseAnswerSets(settings?.answersJson);
  if (!container.sets[name]) {
    container.sets[name] = { ...EMPTY_ANSWERS };
  }
  container.activeSet = name;
  const json = JSON.stringify(container);
  await prisma.workspaceSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, answersJson: json },
    update: { answersJson: json },
  });
  return { activeSet: container.activeSet, sets: Object.keys(container.sets) };
}

export async function createAnswerSet(
  workspaceId: string,
  name: string,
  answers?: SavedAnswers,
): Promise<{ activeSet: string; sets: string[] }> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  const container = parseAnswerSets(settings?.answersJson);
  container.sets[name] = answers ? { ...EMPTY_ANSWERS, ...answers } : { ...EMPTY_ANSWERS };
  const json = JSON.stringify(container);
  await prisma.workspaceSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, answersJson: json },
    update: { answersJson: json },
  });
  return { activeSet: container.activeSet, sets: Object.keys(container.sets) };
}

export async function deleteAnswerSet(
  workspaceId: string,
  name: string,
): Promise<{ activeSet: string; sets: string[] }> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  const container = parseAnswerSets(settings?.answersJson);
  if (name === "default") {
    throw new Error("Cannot delete the default answer set.");
  }
  delete container.sets[name];
  if (container.activeSet === name) container.activeSet = "default";
  if (!container.sets.default) container.sets.default = { ...EMPTY_ANSWERS };
  const json = JSON.stringify(container);
  await prisma.workspaceSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, answersJson: json },
    update: { answersJson: json },
  });
  return { activeSet: container.activeSet, sets: Object.keys(container.sets) };
}

export async function updateSettings(
  workspaceId: string,
  input: Partial<{
    dailyLimit: number;
    requireApproval: boolean;
    aiEnabled: boolean;
    matchThreshold: number;
    timezone: string;
  }>,
): Promise<WorkspaceDto> {
  const updated = await prisma.workspace.update({
    where: { id: workspaceId },
    data: {
      settings: {
        upsert: {
          create: {
            dailyLimit: input.dailyLimit ?? 5,
            requireApproval: input.requireApproval ?? true,
            aiEnabled: input.aiEnabled ?? true,
            matchThreshold: input.matchThreshold ?? 60,
            timezone: input.timezone ?? "UTC",
          },
          update: input,
        },
      },
    },
    include: { settings: true },
  });
  return toWorkspaceDto(updated);
}

export async function setSavedAnswers(
  workspaceId: string,
  answers: SavedAnswers,
): Promise<SavedAnswers> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  const container = parseAnswerSets(settings?.answersJson);
  container.sets[container.activeSet] = { ...EMPTY_ANSWERS, ...answers };
  const json = JSON.stringify(container);
  await prisma.workspaceSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, answersJson: json },
    update: { answersJson: json },
  });
  return container.sets[container.activeSet] ?? { ...EMPTY_ANSWERS };
}

export async function exportWorkspace(workspaceId: string): Promise<Record<string, unknown>> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    include: { settings: true, jobs: true, applications: true },
  });
  if (!workspace) throw new Error("Workspace not found");
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: workspace.settings
      ? {
          dailyLimit: workspace.settings.dailyLimit,
          requireApproval: workspace.settings.requireApproval,
          aiEnabled: workspace.settings.aiEnabled,
          matchThreshold: workspace.settings.matchThreshold,
          timezone: workspace.settings.timezone,
        }
      : null,
    answers: await getSavedAnswers(workspaceId),
    jobs: workspace.jobs.map((job) => ({
      id: job.id,
      title: job.title,
      company: job.company,
      location: job.location,
      employmentType: job.employmentType,
      url: job.url,
      canonicalUrl: job.canonicalUrl,
      externalJobId: job.externalJobId,
      source: job.source,
      descriptionText: job.descriptionText,
      capturedAt: job.capturedAt.toISOString(),
    })),
    applications: workspace.applications.map((application) => ({
      jobId: application.jobId,
      status: application.status,
      appliedAt: application.appliedAt?.toISOString() ?? null,
      interviewAt: application.interviewAt?.toISOString() ?? null,
      followUpAt: application.followUpAt?.toISOString() ?? null,
      notes: application.notes,
    })),
  };
}

export async function importWorkspace(
  workspaceId: string,
  input: Record<string, unknown>,
): Promise<{ jobs: number; applications: number }> {
  const settings = input.settings as Record<string, unknown> | null | undefined;
  if (settings && typeof settings === "object") {
    await updateSettings(workspaceId, {
      dailyLimit: typeof settings.dailyLimit === "number" ? settings.dailyLimit : undefined,
      requireApproval:
        typeof settings.requireApproval === "boolean" ? settings.requireApproval : undefined,
      aiEnabled: typeof settings.aiEnabled === "boolean" ? settings.aiEnabled : undefined,
      matchThreshold:
        typeof settings.matchThreshold === "number" ? settings.matchThreshold : undefined,
      timezone: typeof settings.timezone === "string" ? settings.timezone : undefined,
    });
  }
  const answers = input.answers as SavedAnswers | null | undefined;
  if (answers && typeof answers === "object") {
    await setSavedAnswers(workspaceId, { ...EMPTY_ANSWERS, ...answers });
  }

  const jobs = Array.isArray(input.jobs) ? input.jobs : [];
  const jobIdMap = new Map<string, string>();
  let importedJobs = 0;
  for (const raw of jobs) {
    if (!raw || typeof raw !== "object") continue;
    const job = raw as Record<string, unknown>;
    if (typeof job.title !== "string" || typeof job.company !== "string" || typeof job.url !== "string") {
      continue;
    }
    const result = await captureJob(workspaceId, {
      title: job.title,
      company: job.company,
      url: job.url,
      location: typeof job.location === "string" ? job.location : null,
      employmentType: typeof job.employmentType === "string" ? job.employmentType : null,
      descriptionText: typeof job.descriptionText === "string" ? job.descriptionText : "",
      externalJobId: typeof job.externalJobId === "string" ? job.externalJobId : null,
      source: (job.source === "greenhouse" || job.source === "generic" || job.source === "manual"
        ? job.source
        : "manual") as "greenhouse" | "generic" | "manual",
    });
    if (typeof job.id === "string") jobIdMap.set(job.id, result.job.id);
    importedJobs += 1;
  }

  const applications = Array.isArray(input.applications) ? input.applications : [];
  let importedApplications = 0;
  for (const raw of applications) {
    if (!raw || typeof raw !== "object") continue;
    const application = raw as Record<string, unknown>;
    const oldJobId = typeof application.jobId === "string" ? application.jobId : "";
    const newJobId = jobIdMap.get(oldJobId);
    if (!newJobId) continue;
    await upsertApplication(workspaceId, newJobId, {
      status: typeof application.status === "string" ? application.status : undefined,
      appliedAt: typeof application.appliedAt === "string" ? application.appliedAt : null,
      interviewAt: typeof application.interviewAt === "string" ? application.interviewAt : null,
      followUpAt: typeof application.followUpAt === "string" ? application.followUpAt : null,
      notes: typeof application.notes === "string" ? application.notes : null,
    });
    importedApplications += 1;
  }

  return { jobs: importedJobs, applications: importedApplications };
}

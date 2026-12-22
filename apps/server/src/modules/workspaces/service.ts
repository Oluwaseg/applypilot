import type { RegisterWorkspaceResponse, WorkspaceDto } from "@applypilot/shared-types";
import { prisma } from "../../db/prisma.js";
import type { SavedAnswers } from "@applypilot/validators";
import { assertDirectory } from "../../lib/directory.js";
import { hashToken, hashesMatch } from "../../lib/token.js";
import { badRequest, unauthorized } from "../../lib/errors.js";
import { toWorkspaceDto } from "./dto.js";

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

export async function getSavedAnswers(workspaceId: string): Promise<SavedAnswers> {
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  return parseAnswers(settings?.answersJson);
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
  const json = JSON.stringify(answers);
  await prisma.workspaceSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, answersJson: json },
    update: { answersJson: json },
  });
  return answers;
}

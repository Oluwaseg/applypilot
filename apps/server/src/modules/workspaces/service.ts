import type { RegisterWorkspaceResponse } from "@applypilot/shared-types";
import { prisma } from "../../db/prisma.js";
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

import type { RequestHandler } from "express";
import { WORKSPACE_TOKEN_HEADER, WORKSPACE_TOKEN_PATTERN } from "@applypilot/constants";
import { prisma } from "../db/prisma.js";
import { hashToken, hashesMatch } from "../lib/token.js";
import { forbidden, unauthorized } from "../lib/errors.js";

/**
 * Resolves the workspace from the request token and attaches it to the request.
 * This is the ONLY place workspace identity is established. Repositories must use
 * `req.workspace.id`; they must never accept a workspaceId from client input.
 */
export const requireWorkspace: RequestHandler = async (req, _res, next) => {
  try {
    const token = req.header(WORKSPACE_TOKEN_HEADER);
    if (!token || !WORKSPACE_TOKEN_PATTERN.test(token)) {
      throw unauthorized("Missing or malformed workspace token");
    }

    const tokenHash = hashToken(token);
    const workspace = await prisma.workspace.findUnique({
      where: { tokenHash },
      include: { settings: true },
    });

    if (!workspace || !hashesMatch(workspace.tokenHash, tokenHash)) {
      throw unauthorized();
    }
    if (workspace.archivedAt) {
      throw forbidden("WORKSPACE_ARCHIVED", "This workspace has been archived");
    }

    req.workspace = workspace;
    next();
  } catch (error) {
    next(error);
  }
};

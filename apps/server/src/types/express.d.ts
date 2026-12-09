import type { Workspace, WorkspaceSettings } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      workspace?: Workspace & { settings: WorkspaceSettings | null };
    }
  }
}

export {};

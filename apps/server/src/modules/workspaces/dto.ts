import type { Workspace, WorkspaceSettings } from "@prisma/client";
import type { WorkspaceDto } from "@applypilot/shared-types";

type WorkspaceWithSettings = Workspace & { settings: WorkspaceSettings | null };

export function toWorkspaceDto(workspace: WorkspaceWithSettings): WorkspaceDto {
  return {
    id: workspace.id,
    name: workspace.name,
    rootPath: workspace.rootPath,
    createdAt: workspace.createdAt.toISOString(),
    settings: workspace.settings
      ? {
          dailyLimit: workspace.settings.dailyLimit,
          requireApproval: workspace.settings.requireApproval,
          aiEnabled: workspace.settings.aiEnabled,
          matchThreshold: workspace.settings.matchThreshold,
          timezone: workspace.settings.timezone,
        }
      : null,
  };
}

export interface WorkspaceSettingsDto {
  dailyLimit: number;
  requireApproval: boolean;
  aiEnabled: boolean;
  matchThreshold: number;
  timezone: string;
}

export interface WorkspaceDto {
  id: string;
  name: string;
  rootPath: string | null;
  createdAt: string;
  settings: WorkspaceSettingsDto | null;
}

export type WorkspaceStatus = "unconfigured" | "connected" | "offline" | "unauthorized";

export interface StatusResponse {
  status: WorkspaceStatus;
  workspace: WorkspaceDto | null;
  apiOrigin: string;
  error?: string;
}

export interface HealthResponse {
  ok: boolean;
  version: string;
  uptimeSeconds: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface PageSnapshot {
  url: string;
  title: string;
  capturedAt: string;
}

export interface RegisterWorkspaceResponse {
  created: boolean;
  workspace: WorkspaceDto;
}

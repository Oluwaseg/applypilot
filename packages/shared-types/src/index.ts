import type { JobSnapshotInput, JobSource, ResumeProfile } from "@applypilot/validators";

export type { CaptureJobInput, JobSnapshotInput, JobSource } from "@applypilot/validators";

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

export type ParseStatus = "PENDING" | "PARSED" | "FAILED" | "DRIFTED";

export interface DocumentVersionDto {
  id: string;
  label: string;
  format: "PDF" | "DOCX";
  path: string;
  isOriginal: boolean;
}

export interface DocumentDto {
  id: string;
  baseName: string;
  parseStatus: ParseStatus;
  parseError: string | null;
  needsReview: boolean;
  pairConfidence: number | null;
  pdfPath: string | null;
  docxPath: string | null;
  mtime: number;
  size: number;
  updatedAt: string;
  profile: ResumeProfile | null;
  versions: DocumentVersionDto[];
}

export interface ScanResultDto {
  scannedFiles: number;
  ignored: number;
  documents: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  drifted: number;
  items: DocumentDto[];
}

export type DuplicateMatch = "externalJobId" | "canonicalUrl" | "fingerprint";

export interface JobDto {
  id: string;
  title: string;
  company: string;
  location: string | null;
  employmentType: string | null;
  url: string;
  canonicalUrl: string;
  externalJobId: string | null;
  source: JobSource;
  descriptionText: string;
  fingerprint: string;
  capturedAt: string;
  updatedAt: string;
}

export interface JobCaptureResultDto {
  job: JobDto;
  duplicate: boolean;
  matchedBy: DuplicateMatch | null;
  possibleDuplicates: JobDto[];
}

export interface JobListDto {
  items: JobDto[];
}

/** Response from the background script when it injects the page extractor. */
export interface JobExtractResponseDto {
  ok: boolean;
  url: string;
  snapshot?: JobSnapshotInput;
  error?: string;
}

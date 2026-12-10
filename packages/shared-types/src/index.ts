import type {
  JobRequirementsInput,
  JobSnapshotInput,
  JobSource,
  RequirementMode,
  ResumeProfile,
} from "@applypilot/validators";

export type {
  CaptureJobInput,
  JobRequirementsInput,
  JobSnapshotInput,
  JobSource,
  RequirementItemInput,
  RequirementMode,
} from "@applypilot/validators";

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

export type RequirementSource = "ai" | "rules";

export interface RequirementItemDto {
  label: string;
  category: string;
  aliases: string[];
}

export interface JobRequirementsDto {
  jobId: string;
  title: string;
  company: string;
  seniority: string | null;
  minYears: number | null;
  domain: string;
  mustHave: RequirementItemDto[];
  niceToHave: RequirementItemDto[];
  responsibilities: string[];
  keywords: string[];
  source: RequirementSource;
  model: string;
  fallbackReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RequirementsRequestDto {
  mode?: RequirementMode;
  refresh?: boolean;
}

export type MatchBand = "STRONG" | "POSSIBLE" | "WEAK";

export interface MatchComponentsDto {
  mustCoverage: number;
  niceCoverage: number;
  roleAlignment: number;
  yearsFit: number;
}

export interface ResumeMatchDto {
  documentId: string;
  baseName: string;
  score: number;
  band: MatchBand;
  components: MatchComponentsDto;
  matched: RequirementItemDto[];
  missing: RequirementItemDto[];
  unknown: RequirementItemDto[];
  rationale: string[];
}

export type SelectionSource = "suggested" | "manual";

export interface MatchRunDto {
  id: string;
  jobId: string;
  requirementsSource: RequirementSource;
  results: ResumeMatchDto[];
  bestDocumentId: string | null;
  selectedDocumentId: string | null;
  selectionSource: SelectionSource | null;
  createdAt: string;
}

export interface MatchRunListDto {
  run: MatchRunDto | null;
}

export const APP_NAME = "ApplyPilot";
export const APP_VERSION = "0.1.0";

/** Port the local service listens on. */
export const API_PORT = 7331;
export const API_BASE_PATH = "/api/v1";
export const DEFAULT_API_ORIGIN = `http://127.0.0.1:${API_PORT}`;

/** Header carrying the per-Chrome-profile workspace token. */
export const WORKSPACE_TOKEN_HEADER = "X-Workspace-Token";

/** Token is 32 random bytes, base64url encoded (no padding). */
export const WORKSPACE_TOKEN_LENGTH = 43;
export const WORKSPACE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const APPLICATION_STATUSES = [
  "DISCOVERED",
  "DUPLICATE",
  "SKIPPED",
  "MATCHING",
  "NO_MATCH",
  "READY",
  "FILLING",
  "NEEDS_REVIEW",
  "APPROVED",
  "SUBMITTING",
  "SUBMITTED",
  "FAILED",
  "NEEDS_ATTENTION",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** Statuses that count toward the daily limit. */
export const COUNTED_STATUSES: readonly ApplicationStatus[] = ["SUBMITTED"];

export const STORAGE_KEYS = {
  token: "ap.workspaceToken",
  workspaceId: "ap.workspaceId",
  workspaceName: "ap.workspaceName",
  apiOrigin: "ap.apiOrigin",
  lastJobId: "ap.lastJobId",
  launcherPosition: "ap.launcherPosition",
  launcherHiddenAll: "ap.launcherHiddenAll",
  launcherHiddenDomains: "ap.launcherHiddenDomains",
} as const;

/** Session storage prefix for "Hide until next visit" (one key per host). */
export const LAUNCHER_SESSION_HIDDEN_PREFIX = "ap.launcherHidden:";

export const MESSAGES = {
  getStatus: "workspace/get-status",
  register: "workspace/register",
  testPageAccess: "page/test-access",
  documentsList: "documents/list",
  documentsScan: "documents/scan",
  folderSet: "workspace/set-folder",
  folderPick: "workspace/pick-folder",
  documentOverride: "documents/override",
  documentsMerge: "documents/merge",
  documentSplit: "documents/split",
  jobExtract: "jobs/extract",
  jobCapture: "jobs/capture",
  formDetect: "form/detect",
  formReview: "form/review",
  formFill: "form/fill",
  formWatchNeedsYou: "form/watch-needs-you",
  getReviewResult: "form/get-review-result",
  jobGet: "jobs/get",
  jobMatchGet: "jobs/match-get",
  jobMatch: "jobs/match",
  jobSelect: "jobs/select",
  autofillPlan: "autofill/plan",
  documentFile: "documents/file",
  documentTailor: "documents/tailor",
  documentExportPdf: "documents/export-pdf",
  documentTailored: "documents/tailored",
  applicationGet: "applications/get",
  applicationSave: "applications/save",
  savedAnswersGet: "saved-answers/get",
  savedAnswersSet: "saved-answers/set",
  openSettings: "settings/open",
  panelOpen: "panel/open",
} as const;

/**
 * Canonical candidate fields the autofill matcher maps onto (used from M4).
 * Keeping the list here means the parser, the field rules and the review UI
 * all agree on the same names.
 */
export const CANDIDATE_FIELDS = [
  "firstName",
  "lastName",
  "fullName",
  "email",
  "phone",
  "location",
  "country",
  "linkedin",
  "github",
  "portfolio",
  "workAuthorization",
  "summary",
  "currentCompany",
  "currentTitle",
  "yearsExperience",
] as const;

export type CandidateField = (typeof CANDIDATE_FIELDS)[number];


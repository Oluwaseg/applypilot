import {
  API_BASE_PATH,
  DEFAULT_API_ORIGIN,
  STORAGE_KEYS,
  WORKSPACE_TOKEN_HEADER,
} from "@applypilot/constants";
import type {
  ApiErrorBody,
  ApplicationDto,
  AutofillPlanDto,
  DetectedFieldDto,
  DocumentDto,
  TailorResumeResponseDto,
  FillFormPayloadDto,
  JobCaptureResultDto,
  JobDto,
  JobListDto,
  JobRequirementsDto,
  JobSnapshotInput,
  MatchRunDto,
  RegisterWorkspaceResponse,
  SavedAnswersDto,
  ScanResultDto,
  StatusResponse,
  WorkspaceDto,
} from "@applypilot/shared-types";

interface RequestOptions extends RequestInit {
  token?: string | null;
  timeoutMs?: number;
}

export interface RequestResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export async function getApiOrigin(): Promise<string> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.apiOrigin);
  const value = stored[STORAGE_KEYS.apiOrigin];
  return typeof value === "string" && value.length > 0 ? value : DEFAULT_API_ORIGIN;
}

export async function setApiOrigin(origin: string): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.apiOrigin]: origin });
}

export async function getToken(): Promise<string | null> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.token);
  const value = stored[STORAGE_KEYS.token];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** 32 random bytes, base64url, no padding — matches WORKSPACE_TOKEN_PATTERN. */
function createToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function ensureToken(): Promise<string> {
  const existing = await getToken();
  if (existing) return existing;
  const token = createToken();
  await chrome.storage.local.set({ [STORAGE_KEYS.token]: token });
  return token;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<RequestResult<T>> {
  const { token, timeoutMs = 4000, headers: rawHeaders, ...init } = options;
  const origin = await getApiOrigin();

  const headers = new Headers(rawHeaders);
  headers.set("Content-Type", "application/json");
  if (token) headers.set(WORKSPACE_TOKEN_HEADER, token);

  try {
    const response = await fetch(`${origin}${API_BASE_PATH}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    const data = text ? (JSON.parse(text) as T | ApiErrorBody) : undefined;

    if (!response.ok) {
      const body = data as ApiErrorBody | undefined;
      return {
        ok: false,
        status: response.status,
        error: body?.error?.message ?? `Request failed with ${response.status}`,
      };
    }
    return { ok: true, status: response.status, data: data as T };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "Network error",
    };
  }
}

async function cacheWorkspace(workspace: WorkspaceDto): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.workspaceId]: workspace.id,
    [STORAGE_KEYS.workspaceName]: workspace.name,
  });
}

export async function getStatus(): Promise<StatusResponse> {
  const apiOrigin = await getApiOrigin();
  const token = await getToken();
  if (!token) {
    return { status: "unconfigured", workspace: null, apiOrigin };
  }

  const result = await request<WorkspaceDto>("/workspaces/me", { token, method: "GET" });
  if (result.ok && result.data) {
    await cacheWorkspace(result.data);
    return { status: "connected", workspace: result.data, apiOrigin };
  }
  if (result.status === 401) {
    return { status: "unauthorized", workspace: null, apiOrigin, error: result.error };
  }
  return { status: "offline", workspace: null, apiOrigin, error: result.error };
}

export async function registerWorkspace(name: string): Promise<StatusResponse> {
  const apiOrigin = await getApiOrigin();
  const token = await ensureToken();
  const result = await request<RegisterWorkspaceResponse>("/workspaces", {
    token,
    method: "POST",
    body: JSON.stringify({ name }),
  });

  if (!result.ok || !result.data) {
    return {
      status: result.status === 401 ? "unauthorized" : "offline",
      workspace: null,
      apiOrigin,
      error: result.error,
    };
  }

  await cacheWorkspace(result.data.workspace);
  await chrome.storage.local.remove(STORAGE_KEYS.lastJobId);
  return { status: "connected", workspace: result.data.workspace, apiOrigin };
}

async function authed<T>(path: string, init: RequestOptions = {}): Promise<RequestResult<T>> {
  const token = await getToken();
  if (!token) {
    return { ok: false, status: 401, error: "This profile has no workspace token yet" };
  }
  return request<T>(path, { ...init, token });
}

export function setFolder(rootPath: string): Promise<RequestResult<WorkspaceDto>> {
  return authed<WorkspaceDto>("/workspaces/me/folder", {
    method: "PUT",
    body: JSON.stringify({ rootPath }),
  });
}

export function pickFolder(): Promise<RequestResult<{ path: string | null }>> {
  return authed<{ path: string | null }>("/workspaces/me/pick-folder", {
    method: "POST",
    body: JSON.stringify({}),
    timeoutMs: 120000,
  });
}

export function updateWorkspaceSettings(
  settings: Partial<{
    dailyLimit: number;
    requireApproval: boolean;
    aiEnabled: boolean;
    matchThreshold: number;
    timezone: string;
  }>,
): Promise<RequestResult<WorkspaceDto>> {
  return authed<WorkspaceDto>("/workspaces/me/settings", {
    method: "PUT",
    body: JSON.stringify(settings),
  });
}

export function getSavedAnswers(): Promise<RequestResult<SavedAnswersDto>> {
  return authed<SavedAnswersDto>("/workspaces/me/answers", { method: "GET", timeoutMs: 8000 });
}

export function listAnswerSets(): Promise<RequestResult<{ activeSet: string; sets: string[] }>> {
  return authed<{ activeSet: string; sets: string[] }>("/workspaces/me/answer-sets", {
    method: "GET",
    timeoutMs: 8000,
  });
}

export function setActiveAnswerSet(
  name: string,
): Promise<RequestResult<{ activeSet: string; sets: string[] }>> {
  return authed<{ activeSet: string; sets: string[] }>("/workspaces/me/answer-sets/active", {
    method: "PUT",
    body: JSON.stringify({ name }),
    timeoutMs: 8000,
  });
}

export function createAnswerSet(
  name: string,
  answers?: SavedAnswersDto,
): Promise<RequestResult<{ activeSet: string; sets: string[] }>> {
  return authed<{ activeSet: string; sets: string[] }>("/workspaces/me/answer-sets", {
    method: "POST",
    body: JSON.stringify({ name, answers }),
    timeoutMs: 8000,
  });
}

export function deleteAnswerSet(
  name: string,
): Promise<RequestResult<{ activeSet: string; sets: string[] }>> {
  return authed<{ activeSet: string; sets: string[] }>(`/workspaces/me/answer-sets/${encodeURIComponent(name)}`, {
    method: "DELETE",
    timeoutMs: 8000,
  });
}

export function saveSavedAnswers(
  answers: SavedAnswersDto,
): Promise<RequestResult<SavedAnswersDto>> {
  return authed<SavedAnswersDto>("/workspaces/me/answers", {
    method: "PUT",
    body: JSON.stringify(answers),
    timeoutMs: 8000,
  });
}

export function listDocuments(): Promise<RequestResult<{ items: DocumentDto[] }>> {
  return authed<{ items: DocumentDto[] }>("/documents", { method: "GET" });
}

export function scanDocuments(): Promise<RequestResult<ScanResultDto>> {
  return authed<ScanResultDto>("/documents/scan", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function updateDocumentOverride(
  id: string,
  override: Record<string, unknown>,
): Promise<RequestResult<DocumentDto>> {
  return authed<DocumentDto>(`/documents/${encodeURIComponent(id)}/override`, {
    method: "PATCH",
    body: JSON.stringify({ override }),
  });
}

export function mergeDocuments(
  keepId: string,
  otherId: string,
): Promise<RequestResult<DocumentDto>> {
  return authed<DocumentDto>("/documents/merge", {
    method: "POST",
    body: JSON.stringify({ keepId, otherId }),
  });
}

export function splitDocument(
  id: string,
  format: "PDF" | "DOCX",
): Promise<RequestResult<DocumentDto>> {
  return authed<DocumentDto>(`/documents/${encodeURIComponent(id)}/split`, {
    method: "POST",
    body: JSON.stringify({ format }),
  });
}

export function tailorDocument(
  documentId: string,
  jobId: string,
): Promise<RequestResult<TailorResumeResponseDto>> {
  return authed<TailorResumeResponseDto>(`/documents/${encodeURIComponent(documentId)}/tailor`, {
    method: "POST",
    body: JSON.stringify({ jobId }),
    timeoutMs: 45000,
  });
}

export function listTailoredDocuments(documentId: string): Promise<RequestResult<DocumentDto[]>> {
  return authed<DocumentDto[]>(`/documents/${encodeURIComponent(documentId)}/tailored`, { method: "GET" });
}

export function exportDocumentPdf(documentId: string): Promise<RequestResult<DocumentDto>> {
  return authed<DocumentDto>(`/documents/${encodeURIComponent(documentId)}/export-pdf`, {
    method: "POST",
    timeoutMs: 60000,
  });
}

export function listApplications(): Promise<RequestResult<{ items: ApplicationDto[] }>> {
  return authed<{ items: ApplicationDto[] }>("/applications", { method: "GET" });
}

export function getApplication(jobId: string): Promise<RequestResult<ApplicationDto>> {
  return authed<ApplicationDto>(`/applications/job/${encodeURIComponent(jobId)}`, { method: "GET" });
}

export function exportWorkspaceData(): Promise<RequestResult<Record<string, unknown>>> {
  return authed<Record<string, unknown>>("/workspaces/me/export", { method: "GET" });
}

export function importWorkspaceData(data: Record<string, unknown>): Promise<RequestResult<{ jobs: number; applications: number }>> {
  return authed<{ jobs: number; applications: number }>("/workspaces/me/import", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function saveApplication(
  jobId: string,
  input: { status?: string; documentId?: string | null; appliedAt?: string | null; interviewAt?: string | null; followUpAt?: string | null; notes?: string | null },
): Promise<RequestResult<ApplicationDto>> {
  return authed<ApplicationDto>(`/applications/job/${encodeURIComponent(jobId)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function captureJob(snapshot: JobSnapshotInput): Promise<RequestResult<JobCaptureResultDto>> {
  return authed<JobCaptureResultDto>("/jobs/capture", {
    method: "POST",
    body: JSON.stringify(snapshot),
  });
}

export function listJobs(): Promise<RequestResult<JobListDto>> {
  return authed<JobListDto>("/jobs", { method: "GET" });
}

export function getJobRequirements(
  jobId: string,
): Promise<RequestResult<JobRequirementsDto>> {
  return authed<JobRequirementsDto>(`/jobs/${encodeURIComponent(jobId)}/requirements`, {
    method: "GET",
  });
}

export function matchJob(jobId: string): Promise<RequestResult<MatchRunDto>> {
  return authed<MatchRunDto>(`/jobs/${encodeURIComponent(jobId)}/match`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function getJobMatch(jobId: string): Promise<RequestResult<{ run: MatchRunDto | null }>> {
  return authed<{ run: MatchRunDto | null }>(`/jobs/${encodeURIComponent(jobId)}/match`, {
    method: "GET",
  });
}

export function selectResume(
  jobId: string,
  documentId: string,
): Promise<RequestResult<MatchRunDto>> {
  return authed<MatchRunDto>(`/jobs/${encodeURIComponent(jobId)}/select`, {
    method: "POST",
    body: JSON.stringify({ documentId }),
  });
}

export function getJob(jobId: string): Promise<RequestResult<JobDto>> {
  return authed<JobDto>(`/jobs/${encodeURIComponent(jobId)}`, { method: "GET" });
}

export interface AutofillPlanRequest {
  jobId?: string | null;
  documentId: string;
  fields: DetectedFieldDto[];
  page?: { iframeCount: number; unsupportedShadowRoots: number };
}

export function planAutofill(
  input: AutofillPlanRequest,
): Promise<RequestResult<AutofillPlanDto>> {
  return authed<AutofillPlanDto>("/autofill/plan", {
    method: "POST",
    body: JSON.stringify(input),
    // Must exceed the server's AI budget (up to 40s of attempts): the server
    // degrades to rules/unresolved fields after that, and we need to stay
    // connected long enough to receive its fallback response.
    timeoutMs: 45000,
  });
}

export interface DocumentFileResult {
  ok: boolean;
  base64?: string;
  mime?: string;
  fileName?: string;
  error?: string;
}

/** Fetches resume bytes with the workspace token for an in-page File object. */
export async function fetchDocumentFile(
  downloadPath: string,
): Promise<DocumentFileResult> {
  const token = await getToken();
  if (!token) return { ok: false, error: "This profile has no workspace token yet" };
  const origin = await getApiOrigin();

  try {
    const response = await fetch(`${origin}${API_BASE_PATH}${downloadPath}`, {
      headers: { [WORKSPACE_TOKEN_HEADER]: token },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      return { ok: false, error: `Resume download failed with ${response.status}` };
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 15 * 1024 * 1024) {
      return { ok: false, error: "Resume file is larger than 15 MB" };
    }
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
    }
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const encoded = /filename="([^"]+)"/i.exec(disposition)?.[1] ?? "";
    return {
      ok: true,
      base64: btoa(binary),
      mime: response.headers.get("Content-Type") ?? "application/octet-stream",
      fileName: encoded ? decodeURIComponent(encoded) : "resume",
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Network error",
    };
  }
}

export type { FillFormPayloadDto, DetectedFieldDto };

export interface PageAccessResult {
  ok: boolean;
  title?: string;
  url?: string;
  error?: string;
}

/** Proves activeTab + scripting work: reads the page the user acted on. */
export async function testPageAccess(): Promise<PageAccessResult> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    return { ok: false, error: "No active tab" };
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ title: document.title, url: location.href }),
    });
    const first = results[0]?.result;
    if (!first) return { ok: false, error: "No result from page" };
    return { ok: true, title: first.title, url: first.url };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not access this page",
    };
  }
}

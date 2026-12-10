import {
  API_BASE_PATH,
  DEFAULT_API_ORIGIN,
  STORAGE_KEYS,
  WORKSPACE_TOKEN_HEADER,
} from "@applypilot/constants";
import type {
  ApiErrorBody,
  DocumentDto,
  JobCaptureResultDto,
  JobListDto,
  JobRequirementsDto,
  JobSnapshotInput,
  MatchRunDto,
  RegisterWorkspaceResponse,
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
  return { status: "connected", workspace: result.data.workspace, apiOrigin };
}

async function authed<T>(path: string, init: RequestInit = {}): Promise<RequestResult<T>> {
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

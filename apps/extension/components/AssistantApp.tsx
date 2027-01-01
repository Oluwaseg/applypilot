import { useCallback, useEffect, useRef, useState } from "react";
import {
  APP_NAME,
  LAUNCHER_SESSION_HIDDEN_PREFIX,
  MESSAGES,
  STORAGE_KEYS,
} from "@applypilot/constants";
import type {
  ApplicationDto,
  AutofillPlanDto,
  DocumentDto,
  FillFormPayloadDto,
  FillFormResponseDto,
  JobDto,
  MatchRunDto,
  ResumeMatchDto,
  StatusResponse,
  TailorResumeResponseDto,
} from "@applypilot/shared-types";
import type { DocumentFileResult, RequestResult } from "../lib/api";
import { APP_LOGO_DATA_URI } from "../lib/brand";
import { PANEL_STYLES } from "../lib/panelStyles";
import {
  detectFormFields,
  getReviewResult,
  isFrameFormSignal,
  pageHasApplicationForm,
  reviewAndFillForm,
  watchNeedsYouFields,
} from "../lib/form";

const CONTEXT_INVALIDATED_MESSAGE =
  "ApplyPilot was updated or reloaded. Refresh this page to reconnect.";

function isExtensionContextInvalidated(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /extension context invalidated/i.test(message);
}

function describeError(error: unknown, fallback: string): string {
  if (isExtensionContextInvalidated(error)) return CONTEXT_INVALIDATED_MESSAGE;
  const message = error instanceof Error ? error.message : "";
  if (/signal timed out|timed out|abort/i.test(message)) {
    return "The request timed out. Check that the local service is running, then try again.";
  }
  return message || fallback;
}

async function send<T>(message: unknown): Promise<T> {
  if (!chrome.runtime?.id) {
    throw new Error(CONTEXT_INVALIDATED_MESSAGE);
  }
  try {
    const response = (await chrome.runtime.sendMessage(message)) as T | undefined;
    if (response === undefined) {
      throw new Error("The ApplyPilot background did not respond. Refresh the page and try again.");
    }
    return response;
  } catch (error) {
    if (isExtensionContextInvalidated(error)) {
      throw new Error(CONTEXT_INVALIDATED_MESSAGE);
    }
    throw error;
  }
}

function storageGet(keys: string | string[]): Promise<Record<string, unknown>> {
  try {
    return chrome.storage.local.get(keys).catch(() => ({}));
  } catch {
    return Promise.resolve({});
  }
}

function storageSet(values: Record<string, unknown>): Promise<void> {
  try {
    return chrome.storage.local.set(values).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

function shorten(value: string, max = 110): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function fieldKind(type: string): string {
  const value = type.toLowerCase();
  if (value === "checkbox") return "Checkbox";
  if (value === "radio" || value === "button-group") return "Choice";
  if (value === "checkbox-group") return "Choices";
  if (value.startsWith("select")) return "Dropdown";
  if (value === "file") return "Upload";
  if (value === "textarea") return "Long answer";
  if (value === "date") return "Date";
  if (value === "number") return "Number";
  return "Text";
}

const SOURCE_LABEL: Record<AutofillPlanDto["fields"][number]["source"], string> = {
  rules: "profile",
  template: "saved",
  ai: "AI draft",
};

type Busy = "match" | "choose" | "scan" | "fill" | "tailor" | null;

interface LauncherPos {
  left: number;
  top: number;
}

const LAUNCHER_MARGIN = 16;

function clampLauncher(left: number, top: number, width: number, height: number): LauncherPos {
  const maxLeft = Math.max(LAUNCHER_MARGIN, window.innerWidth - width - LAUNCHER_MARGIN);
  const maxTop = Math.max(LAUNCHER_MARGIN, window.innerHeight - height - LAUNCHER_MARGIN);
  return {
    left: Math.min(Math.max(LAUNCHER_MARGIN, left), maxLeft),
    top: Math.min(Math.max(LAUNCHER_MARGIN, top), maxTop),
  };
}

type IconName =
  | "alert"
  | "briefcase"
  | "check"
  | "clock"
  | "close"
  | "file"
  | "info"
  | "pin"
  | "refresh"
  | "settings"
  | "shield"
  | "sparkles"
  | "trash";

function Icon({ name }: { name: IconName }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (name) {
    case "alert":
      return (
        <svg {...common}>
          <path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      );
    case "briefcase":
      return (
        <svg {...common}>
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      );
    case "file":
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      );
    case "pin":
      return (
        <svg {...common}>
          <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 1 1-2.6-6.4" />
          <path d="M21 3v6h-6" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6L12 3Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...common}>
          <path d="m12 3-1.9 5.1L5 10l5.1 1.9L12 17l1.9-5.1L19 10l-5.1-1.9L12 3Z" />
          <path d="M5 3v4M3 5h4M19 17v4M17 19h4" />
        </svg>
      );
    case "trash":
      return (
        <svg {...common}>
          <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
        </svg>
      );
    case "clock":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
        </svg>
      );
  }
}

function companyHue(name: string): number {
  let sum = 0;
  for (const char of name) sum = (sum + char.charCodeAt(0)) % 360;
  return sum;
}

export default function AssistantApp() {
  const [open, setOpen] = useState(false);
  const [formDetected, setFormDetected] = useState(false);
  const [hiddenAll, setHiddenAll] = useState(false);
  const [hiddenDomains, setHiddenDomains] = useState<string[]>([]);
  const [hiddenForVisit, setHiddenForVisit] = useState(false);

  const host = typeof location !== "undefined" ? location.hostname : "";
  const sessionHiddenKey = `${LAUNCHER_SESSION_HIDDEN_PREFIX}${host}`;

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener("applypilot:open", handler);
    return () => window.removeEventListener("applypilot:open", handler);
  }, []);

  // Close the panel with Escape, back to the floating button.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  // Load the "hide button" choices so a hidden launcher stays hidden.
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(sessionHiddenKey) === "1") setHiddenForVisit(true);
    } catch {
      // Some pages block session storage.
    }
    void storageGet([
      STORAGE_KEYS.launcherHiddenAll,
      STORAGE_KEYS.launcherHiddenDomains,
    ]).then((stored) => {
      if (stored[STORAGE_KEYS.launcherHiddenAll] === true) setHiddenAll(true);
      const domains = stored[STORAGE_KEYS.launcherHiddenDomains];
      if (Array.isArray(domains)) {
        setHiddenDomains(domains.filter((item): item is string => typeof item === "string"));
      }
    });
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local") return;
      if (STORAGE_KEYS.launcherHiddenAll in changes) {
        setHiddenAll(changes[STORAGE_KEYS.launcherHiddenAll]?.newValue === true);
      }
      if (STORAGE_KEYS.launcherHiddenDomains in changes) {
        const next = changes[STORAGE_KEYS.launcherHiddenDomains]?.newValue;
        setHiddenDomains(
          Array.isArray(next) ? next.filter((item): item is string => typeof item === "string") : [],
        );
      }
    };
    chrome.storage.onChanged.addListener(onStorage);
    return () => {
      try {
        chrome.storage.onChanged.removeListener(onStorage);
      } catch {
        // The extension context may already be invalidated after a reload.
      }
    };
  }, [sessionHiddenKey]);
  const [pos, setPos] = useState<LauncherPos | null>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const draggedRef = useRef(false);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; left: number; top: number } | null>(null);

  // Show the launcher only on pages that contain an application form (in this
  // document or in an embedded frame).
  useEffect(() => {
    let found = false;
    let timer = 0;
    let interval = 0;
    const markFound = (): void => {
      if (found) return;
      found = true;
      setFormDetected(true);
      if (interval) window.clearInterval(interval);
    };
    const check = (): void => {
      if (found) return;
      if (pageHasApplicationForm()) markFound();
    };
    const onMessage = (event: MessageEvent): void => {
      if (isFrameFormSignal(event)) markFound();
    };
    check();
    window.addEventListener("message", onMessage);
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(check, 600);
    });
    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    if (!found) interval = window.setInterval(check, 2000);
    return () => {
      window.removeEventListener("message", onMessage);
      observer.disconnect();
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  // Restore saved launcher position.
  useEffect(() => {
    void storageGet(STORAGE_KEYS.launcherPosition).then((stored) => {
      const value = stored[STORAGE_KEYS.launcherPosition] as LauncherPos | undefined;
      if (value && typeof value.left === "number" && typeof value.top === "number") {
        const el = launcherRef.current;
        const width = el?.offsetWidth ?? 50;
        const height = el?.offsetHeight ?? 50;
        setPos(clampLauncher(value.left, value.top, width, height));
      }
    });
  }, []);

  // Keep the launcher inside the window when the window is resized.
  useEffect(() => {
    const onResize = () => {
      const el = launcherRef.current;
      if (!el) return;
      setPos((current) =>
        current ? clampLauncher(current.left, current.top, el.offsetWidth, el.offsetHeight) : current,
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  function onLauncherPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    draggedRef.current = false;
    dragStartRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      left: rect.left,
      top: rect.top,
    };
    el.setPointerCapture(event.pointerId);
  }

  function onLauncherPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    const start = dragStartRef.current;
    const el = event.currentTarget;
    if (!start) return;
    const dx = event.clientX - start.pointerX;
    const dy = event.clientY - start.pointerY;
    if (!draggedRef.current && Math.hypot(dx, dy) < 4) return;
    draggedRef.current = true;
    setPos(clampLauncher(start.left + dx, start.top + dy, el.offsetWidth, el.offsetHeight));
  }

  function onLauncherPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    if (!start) return;
    if (draggedRef.current) {
      const el = event.currentTarget;
      const rect = el.getBoundingClientRect();
      const next = clampLauncher(rect.left, rect.top, el.offsetWidth, el.offsetHeight);
      setPos(next);
      void storageSet({ [STORAGE_KEYS.launcherPosition]: next });
    }
  }

  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<JobDto | null>(null);
  const [run, setRun] = useState<MatchRunDto | null>(null);
  const [plan, setPlan] = useState<AutofillPlanDto | null>(null);
  const [fillResult, setFillResult] = useState<FillFormResponseDto | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"fill" | "needs">("fill");
  const [showAll, setShowAll] = useState(false);
  const [showAllUnresolved, setShowAllUnresolved] = useState(false);
  const [tailorResult, setTailorResult] = useState<TailorResumeResponseDto | null>(null);
  const [pdfExported, setPdfExported] = useState(false);
  const [tailoredHistory, setTailoredHistory] = useState<DocumentDto[]>([]);
  const [application, setApplication] = useState<ApplicationDto | null>(null);

  // Status + last captured job tracking.
  useEffect(() => {
    let alive = true;
    void send<StatusResponse>({ type: MESSAGES.getStatus })
      .then((next) => {
        if (alive) setStatus(next);
      })
      .catch((caught) => {
        if (!alive) return;
        if (isExtensionContextInvalidated(caught)) {
          setStatus(null);
          setError(CONTEXT_INVALIDATED_MESSAGE);
          return;
        }
        setStatus({
          status: "offline",
          workspace: null,
          apiOrigin: "",
          error: describeError(caught, "Extension background unavailable"),
        });
      });

    void storageGet(STORAGE_KEYS.lastJobId).then((stored) => {
      const value = stored[STORAGE_KEYS.lastJobId];
      if (alive && typeof value === "string" && value.length > 0) setJobId(value);
    });

    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local" || !(STORAGE_KEYS.lastJobId in changes)) return;
      const value = changes[STORAGE_KEYS.lastJobId]?.newValue;
      const next = typeof value === "string" && value.length > 0 ? value : null;
      setPlan(null);
      setFillResult(null);
      setError(null);
      setNotice(null);
      setJobId(next);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => {
      alive = false;
      try {
        chrome.storage.onChanged.removeListener(listener);
      } catch {
        // The extension context may already be invalidated after a reload.
      }
    };
  }, []);

  // Load job + latest match when the job id changes.
  useEffect(() => {
    if (!jobId) {
      setJob(null);
      setRun(null);
      setApplication(null);
      return;
    }
    let alive = true;
    setJob(null);
    setRun(null);
    setApplication(null);
    setPlan(null);
    setFillResult(null);
    setError(null);
    setNotice(null);
    setShowAll(false);
    setShowAllUnresolved(false);
    setTab("fill");
    setTailorResult(null);
    void Promise.all([
      send<RequestResult<JobDto>>({ type: MESSAGES.jobGet, jobId }),
      send<RequestResult<{ run: MatchRunDto | null }>>({ type: MESSAGES.jobMatchGet, jobId }),
      send<RequestResult<ApplicationDto>>({ type: MESSAGES.applicationGet, jobId }),
    ]).then(([jobRes, matchRes, appRes]) => {
      if (!alive) return;
      if (jobRes.ok && jobRes.data) setJob(jobRes.data);
      else setError(jobRes.error ?? "Could not load the last captured job.");
      if (matchRes.ok && matchRes.data) setRun(matchRes.data.run);
      if (appRes.ok && appRes.data) setApplication(appRes.data);
      else setApplication(null);
    }).catch((caught) => {
      if (alive) setError(describeError(caught, "Could not load the last captured job."));
    });
    return () => { alive = false; };
  }, [jobId]);

  const selected = run?.selectedDocumentId
    ? run.results.find((result) => result.documentId === run.selectedDocumentId) ?? null
    : null;

  useEffect(() => {
    if (!selected?.documentId) {
      setTailoredHistory([]);
      return;
    }
    let alive = true;
    void send<RequestResult<{ items: DocumentDto[] }>>({
      type: MESSAGES.documentTailored,
      documentId: selected.documentId,
    })
      .then((response) => {
        if (!alive) return;
        if (response.ok && response.data) setTailoredHistory(response.data.items);
        else setTailoredHistory([]);
      })
      .catch(() => {
        if (alive) setTailoredHistory([]);
      });
    return () => {
      alive = false;
    };
  }, [selected?.documentId]);

  const resetPlan = useCallback(() => {
    setPlan(null);
    setFillResult(null);
    setError(null);
    setNotice(null);
    setShowAll(false);
    setShowAllUnresolved(false);
    setTab("fill");
    setTailorResult(null);
  }, []);

  async function rank() {
    if (!jobId) return;
    setBusy("match");
    setError(null);
    setTailorResult(null);
    try {
      const response = await send<RequestResult<MatchRunDto>>({ type: MESSAGES.jobMatch, jobId });
      if (!response.ok || !response.data) {
        setError(response.error ?? "Could not rank the resumes.");
        return;
      }
      setRun(response.data);
    } catch (caught) {
      setError(describeError(caught, "Could not rank the resumes."));
    } finally {
      setBusy(null);
    }
  }

  async function choose(documentId: string) {
    if (!jobId) return;
    setBusy("choose");
    setError(null);
    setTailorResult(null);
    try {
      const response = await send<RequestResult<MatchRunDto>>({
        type: MESSAGES.jobSelect,
        jobId,
        documentId,
      });
      if (!response.ok || !response.data) {
        setError(response.error ?? "Could not record this resume.");
        return;
      }
      setRun(response.data);
      resetPlan();
    } catch (caught) {
      setError(describeError(caught, "Could not record this resume."));
    } finally {
      setBusy(null);
    }
  }

  async function tailor() {
    if (!jobId || !selected) return;
    setBusy("tailor");
    setError(null);
    setNotice(null);
    setPdfExported(false);
    try {
      const response = await send<RequestResult<TailorResumeResponseDto>>({
        type: MESSAGES.documentTailor,
        documentId: selected.documentId,
        jobId,
      });
      if (!response.ok || !response.data?.document?.id) {
        setError(response.error ?? "Could not tailor this resume.");
        return;
      }
      setTailorResult(response.data);
      setNotice("Tailored resume ready for review.");
    } catch (caught) {
      setError(describeError(caught, "Could not tailor this resume."));
    } finally {
      setBusy(null);
    }
  }

  async function applyTailored() {
    if (!jobId || !tailorResult) return;
    setBusy("tailor");
    setError(null);
    try {
      const tailoredId = tailorResult.document.id;
      const matchResponse = await send<RequestResult<MatchRunDto>>({
        type: MESSAGES.jobMatch,
        jobId,
      });
      if (matchResponse.ok && matchResponse.data) setRun(matchResponse.data);
      const selectResponse = await send<RequestResult<MatchRunDto>>({
        type: MESSAGES.jobSelect,
        jobId,
        documentId: tailoredId,
      });
      if (selectResponse.ok && selectResponse.data) setRun(selectResponse.data);
      resetPlan();
      setNotice("Tailored resume created and selected.");
    } catch (caught) {
      setError(describeError(caught, "Could not use the tailored resume."));
    } finally {
      setBusy(null);
    }
  }

  function discardTailored() {
    setTailorResult(null);
    setPdfExported(false);
    setNotice("Kept your original resume.");
  }

  async function exportTailoredPdf() {
    if (!tailorResult) return;
    setBusy("tailor");
    setError(null);
    try {
      const response = await send<RequestResult<DocumentDto>>({
        type: MESSAGES.documentExportPdf,
        documentId: tailorResult.document.id,
      });
      if (!response.ok || !response.data) {
        setError(response.error ?? "Could not export the tailored resume to PDF.");
        return;
      }
      setPdfExported(true);
      setNotice("Tailored resume exported to PDF.");
    } catch (caught) {
      setError(describeError(caught, "Could not export the tailored resume to PDF."));
    } finally {
      setBusy(null);
    }
  }

  async function saveApplicationStatus(status: string) {
    if (!jobId) return;
    setBusy("choose");
    setError(null);
    try {
      const response = await send<RequestResult<ApplicationDto>>({
        type: MESSAGES.applicationSave,
        jobId,
        input: {
          status,
          documentId: selected?.documentId ?? application?.documentId ?? null,
          appliedAt:
            status === "APPLIED"
              ? new Date().toISOString()
              : application?.appliedAt ?? null,
        },
      });
      if (!response.ok || !response.data) {
        setError(response.error ?? "Could not save the application status.");
        return;
      }
      setApplication(response.data);
      setNotice(`Application marked ${status.toLowerCase()}.`);
    } catch (caught) {
      setError(describeError(caught, "Could not save the application status."));
    } finally {
      setBusy(null);
    }
  }

  async function scan() {
    if (!jobId || !selected) return;
    setBusy("scan");
    setError(null);
    setNotice(null);
    setFillResult(null);

    try {
      const detected = await detectFormFields();
      const fields = detected.fields ?? [];
      if (fields.length === 0) {
        setPlan(null);
        setError("No application fields were found on this page. Open the employer's form first.");
        return;
      }
      setFormDetected(true);
      setTab("fill");

      const response = await send<RequestResult<AutofillPlanDto>>({
        type: MESSAGES.autofillPlan,
        input: {
          jobId,
          documentId: selected.documentId,
          fields,
          page: {
            iframeCount: detected.iframeCount ?? 0,
            unsupportedShadowRoots: detected.unsupportedShadowRoots ?? 0,
          },
        },
      });
      if (!response.ok || !response.data) {
        setPlan(null);
        setError(response.error ?? "Could not plan this form.");
        return;
      }
      setPlan(response.data);
    } catch (caught) {
      setPlan(null);
      setError(describeError(caught, "Could not read a form on this page."));
    } finally {
      setBusy(null);
    }
  }

  async function fill() {
    if (!plan) return;
    setBusy("fill");
    setError(null);
    setNotice(null);
    setFillResult(null);

    try {
      const mappings = plan.fields
        .filter((field) => field.value !== null && field.type !== "file")
        .map((field) => ({
          fieldId: field.fieldId,
          value: field.value ?? "",
          type: field.type,
          tag:
            field.type === "file"
              ? "input"
              : field.type === "select-one" || field.type === "select-multiple"
                ? "select"
                : field.type === "textarea"
                  ? "textarea"
                  : field.type === "contenteditable"
                    ? "contenteditable"
                    : "input",
          label: field.label,
          source: field.source,
        }));

      let filePayload: FillFormPayloadDto["file"] = null;
      if (plan.file) {
        const downloaded = await send<DocumentFileResult>({
          type: MESSAGES.documentFile,
          downloadPath: plan.file.downloadPath,
        });
        if (!downloaded.ok || !downloaded.base64) {
          setError(
            downloaded.error ?? "The chosen resume could not be downloaded. The form was not filled.",
          );
          return;
        }
        filePayload = {
          fieldId:
            plan.fields.find(
              (field) => field.type === "file" && field.matchedField === "resumeFile",
            )?.fieldId ??
            plan.fields.find((field) => field.type === "file")?.fieldId ??
            "",
          name: downloaded.fileName ?? plan.file.fileName,
          mime: downloaded.mime ?? plan.file.mime,
          base64: downloaded.base64,
        };
        if (!filePayload.fieldId) {
          setError("The page has no file input for the resume. Fill it manually.");
          return;
        }
      }

      const reviewResponse = await reviewAndFillForm({
        mappings,
        file: filePayload,
      });
      if (!reviewResponse.modalShown) {
        setError("The review panel did not open on this page.");
        return;
      }

      let pollAttempts = 0;
      const maxPolls = 9000;
      let result: ReturnType<typeof getReviewResult> | null = null;
      while (pollAttempts < maxPolls) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        pollAttempts += 1;
        result = getReviewResult();
        if (result && (result.ok || (result.error && result.error !== "no result yet"))) break;
        if (!document.getElementById("applypilot-review-modal")) break;
      }

      if (!result || !result.ok || !result.outcome) {
        if (result?.ok && result.error) {
          setNotice(result.error);
        } else if (result?.error?.startsWith("Review cancelled")) {
          setNotice(result.error);
        } else {
          setError(result?.error ?? "The review was cancelled or timed out.");
        }
        return;
      }
      const outcome = result.outcome;
      setFillResult({
        ok: true,
        filled: outcome.filled,
        failed: outcome.failed,
        fileOk: outcome.fileOk,
        results: outcome.results,
        modalShown: outcome.modalShown,
      });
      if (outcome.failed === 0 && outcome.fileOk !== false) {
        setTab("needs");
      }
    } catch (caught) {
      setError(describeError(caught, "Could not fill this form."));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (!plan?.unresolved?.length) return;
    watchNeedsYouFields(
      plan.unresolved.map((field) => ({ fieldId: field.fieldId, label: field.label })),
    );
  }, [plan]);

  const unresolved = plan?.unresolved ?? [];
  const requiredGaps = unresolved.filter((field) => field.required);
  const fileFailed = fillResult?.fileOk === false;
  const fillFailed = fillResult ? fillResult.failed > 0 || fillResult.fileOk === false : false;
  const visibleFields = plan ? (showAll ? plan.fields : plan.fields.slice(0, 6)) : [];
  const visibleUnresolved = showAllUnresolved ? unresolved : unresolved.slice(0, 6);
  const fieldLabel = (fieldId: string): string =>
    plan?.fields.find((field) => field.fieldId === fieldId)?.label ??
    unresolved.find((field) => field.fieldId === fieldId)?.label ??
    fieldId;
  const failedFillFields =
    fillResult?.results
      .filter((result) => !result.ok)
      .map((result) => fieldLabel(result.fieldId)) ?? [];
  const statusTone = !status
    ? "idle"
    : status.status === "connected"
      ? "ok"
      : status.status === "offline"
        ? "bad"
        : "warn";
  const statusLabel = !status
    ? "Checking service…"
    : status.status === "connected"
      ? "Service connected"
      : status.status === "offline"
        ? "Service offline"
        : status.status === "unconfigured"
          ? "Profile not set up"
          : "Token not recognised";
  const gateCount = requiredGaps.length + (fileFailed ? 1 : 0);
  const launcherHidden =
    hiddenForVisit || hiddenAll || (host.length > 0 && hiddenDomains.includes(host));

  function hideForVisit(): void {
    try {
      window.sessionStorage.setItem(sessionHiddenKey, "1");
    } catch {
      // Some pages block session storage.
    }
    setOpen(false);
    setHiddenForVisit(true);
  }

  function hideOnDomain(): void {
    const next = host && !hiddenDomains.includes(host) ? [...hiddenDomains, host] : hiddenDomains;
    setHiddenDomains(next);
    setOpen(false);
    void storageSet({ [STORAGE_KEYS.launcherHiddenDomains]: next });
  }

  function hideEverywhere(): void {
    setHiddenAll(true);
    setOpen(false);
    void storageSet({ [STORAGE_KEYS.launcherHiddenAll]: true });
  }

  return (
    <div className="ap-root">
      <style>{PANEL_STYLES}</style>

      {!open && formDetected && !launcherHidden && (
        <div
          className={`ap-launcher-area${pos ? " ap-placed" : ""}`}
          style={pos ? { left: pos.left, top: pos.top } : undefined}
        >
          <button
            ref={launcherRef}
            type="button"
            className="ap-launcher"
            onPointerDown={onLauncherPointerDown}
            onPointerMove={onLauncherPointerMove}
            onPointerUp={onLauncherPointerUp}
            onPointerCancel={onLauncherPointerUp}
            onClick={() => {
              if (draggedRef.current) {
                draggedRef.current = false;
                return;
              }
              setOpen(true);
            }}
            title={`Open ${APP_NAME} (drag to move)`}
            aria-label={`Open ${APP_NAME}`}
          >
            <span className="ap-launcher-mark" aria-hidden="true">
              <img src={APP_LOGO_DATA_URI} alt="" />
            </span>
          </button>
          <button
            type="button"
            className="ap-launcher-x"
            onClick={hideForVisit}
            title="Hide until next visit"
            aria-label="Hide until next visit"
          >
            <Icon name="close" />
          </button>
          <div className="ap-launcher-menu" aria-label={`Hide ${APP_NAME}`}>
            <div className="ap-launcher-menu-card">
              <button type="button" className="ap-launcher-menu-item" onClick={hideForVisit}>
                Hide until next visit
              </button>
              <button type="button" className="ap-launcher-menu-item" onClick={hideOnDomain}>
                Hide on this domain
              </button>
              <button
                type="button"
                className="ap-launcher-menu-item ap-danger"
                onClick={hideEverywhere}
              >
                Hide on all websites
              </button>
            </div>
          </div>
        </div>
      )}

      {open && (
        <aside className="ap-panel" aria-label={`${APP_NAME} assistant`}>
          <header className="ap-head">
            <div className="ap-brand">
              <div className="ap-logo" aria-hidden="true">
                <img src={APP_LOGO_DATA_URI} alt="" />
              </div>
              <div className="ap-brand-text">
                <div className="ap-brand-name">{APP_NAME}</div>
                <div className="ap-status">
                  <span className={`ap-dot ${statusTone}`} />
                  {statusLabel}
                  {status?.workspace && (
                    <>
                      <span className="ap-sep" aria-hidden />
                      <span className="ap-ws" title={status.workspace.name}>
                        {status.workspace.name}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div className="ap-head-tools">
              <button
                type="button"
                className="ap-icon-btn"
                onClick={() => void send({ type: MESSAGES.openSettings })
                  .catch(() => undefined)}
                title="Settings"
                aria-label="Settings"
              >
                <Icon name="settings" />
              </button>
              <button
                type="button"
                className="ap-icon-btn ap-icon-btn-close"
                onClick={() => setOpen(false)}
                title="Close"
                aria-label="Close"
              >
                <Icon name="close" />
              </button>
            </div>
          </header>

          <div className="ap-body">
            {error && (
              <div className="ap-alert ap-alert-error" role="alert">
                <Icon name="alert" />
                <div>
                  <strong>Something went wrong</strong>
                  <p>{error}</p>
                </div>
              </div>
            )}

            {notice && !error && !fillResult && (
              <div className="ap-alert ap-alert-info">
                <Icon name="info" />
                <div>
                  <p>{notice}</p>
                </div>
              </div>
            )}

            {status && status.status !== "connected" && (
              <div className="ap-alert ap-alert-warn">
                <Icon name="alert" />
                <div>
                  {status.status === "offline" && (
                    <>
                      <strong>Local service offline</strong>
                      <p>
                        Start it with <code>pnpm dev:server</code>, then try again.
                      </p>
                    </>
                  )}
                  {status.status === "unconfigured" && (
                    <>
                      <strong>Set up this profile</strong>
                      <p>Open the ApplyPilot popup and create a workspace first.</p>
                    </>
                  )}
                  {status.status === "unauthorized" && (
                    <>
                      <strong>Token not recognised</strong>
                      <p>Check this profile&apos;s workspace in the popup.</p>
                    </>
                  )}
                </div>
              </div>
            )}

            {!jobId && (
              <div className="ap-empty">
                <div className="ap-empty-icon">
                  <Icon name="briefcase" />
                </div>
                <strong>No job captured yet</strong>
                <p>Open the ApplyPilot popup and capture the job you are viewing to get started.</p>
              </div>
            )}

            {jobId && job && (
              <section className="ap-job">
                <div className="ap-job-top">
                  <div className="ap-job-co">
                    <div
                      className="ap-co-avatar"
                      aria-hidden="true"
                      style={{
                        background: `linear-gradient(135deg, hsl(${companyHue(job.company)} 68% 44%), hsl(${(companyHue(job.company) + 36) % 360} 72% 56%))`,
                      }}
                    >
                      {job.company.trim().charAt(0).toUpperCase() || "J"}
                    </div>
                    <div className="ap-co-text">
                      <strong className="ap-co-name">{job.company}</strong>
                      <span className="ap-co-sub">
                        {job.location ?? "Location not listed"}
                      </span>
                    </div>
                  </div>
                  {selected ? (
                    <div
                      className={`ap-ring ${selected.band.toLowerCase()}`}
                      style={
                        {
                          "--pct": Math.max(0, Math.min(100, selected.score)),
                        } as React.CSSProperties
                      }
                      title={`Resume match ${selected.score.toFixed(1)} out of 100`}
                    >
                      <span className="ap-ring-label">{Math.round(selected.score)}%</span>
                    </div>
                  ) : application ? (
                    <span className={`ap-app-pill ${application.status.toLowerCase()}`}>
                      {application.status.toLowerCase()}
                    </span>
                  ) : null}
                </div>
                <h1 className="ap-job-title">{job.title}</h1>
                <div className="ap-job-meta">
                  <span className="ap-meta-item">
                    <Icon name="briefcase" />
                    {job.source.toLowerCase()}
                  </span>
                  <span className="ap-meta-item">
                    <Icon name="clock" />
                    Captured {new Date(job.capturedAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="ap-job-foot">
                  <label className="ap-job-status-label" htmlFor="ap-app-status">
                    Application status
                  </label>
                  <div className="ap-select-wrap ap-select-sm">
                    <select
                      id="ap-app-status"
                      className="ap-select"
                      value={application?.status ?? "SAVED"}
                      onChange={(event) => void saveApplicationStatus(event.target.value)}
                      disabled={busy !== null}
                      aria-label="Application status"
                    >
                      <option value="SAVED">Saved</option>
                      <option value="APPLIED">Applied</option>
                      <option value="INTERVIEW">Interview</option>
                      <option value="OFFER">Offer</option>
                      <option value="REJECTED">Rejected</option>
                      <option value="WITHDRAWN">Withdrawn</option>
                    </select>
                  </div>
                </div>
                {application?.appliedAt && (
                  <p className="ap-hint">Applied on {new Date(application.appliedAt).toLocaleDateString()}</p>
                )}
              </section>
            )}

            {selected && !plan && !tailorResult && (
              <div className="ap-actions">
                <button
                  type="button"
                  className="ap-btn ap-btn-primary ap-btn-lg ap-action-main"
                  onClick={() => void scan()}
                  disabled={busy !== null}
                >
                  {busy === "scan" ? (
                    <>
                      <span className="ap-spinner" />
                      Reading the form…
                    </>
                  ) : (
                    <>
                      <Icon name="sparkles" />
                      Autofill this application
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="ap-btn ap-btn-secondary ap-action-second"
                  onClick={() => void tailor()}
                  disabled={busy !== null}
                >
                  {busy === "tailor" ? (
                    <>
                      <span className="ap-spinner" />
                      Tailoring…
                    </>
                  ) : (
                    <>
                      <Icon name="sparkles" />
                      Generate custom resume for this job
                    </>
                  )}
                </button>
              </div>
            )}

            {tailoredHistory.length > 0 && (
              <section className="ap-card ap-resume">
                <div className="ap-resume-head">
                  <span className="ap-label">Tailoring history</span>
                </div>
                <ul className="ap-list">
                  {tailoredHistory.map((doc) => (
                    <li key={doc.id} className="ap-row">
                      <span className="ap-hint">{doc.baseName}</span>
                      <button
                        type="button"
                        className="ap-btn ap-btn-secondary"
                        onClick={() => void choose(doc.id)}
                        disabled={busy !== null}
                      >
                        Use this
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {jobId && !job && !error && (
              <div className="ap-card ap-skeleton">Loading captured job…</div>
            )}

            {jobId && run && run.results.length > 0 && (
              <section className="ap-card ap-resume">
                <div className="ap-resume-head">
                  <div className="ap-sec-title">
                    <span className="ap-sec-icon" aria-hidden="true">
                      <Icon name="file" />
                    </span>
                    <span>Resume</span>
                  </div>
                  <div className="ap-resume-tools">
                    {selected && (
                      <span className={`ap-band ${selected.band.toLowerCase()}`}>
                        <span className="ap-band-dot" aria-hidden />
                        {selected.score.toFixed(1)} · {selected.band.toLowerCase()}
                      </span>
                    )}
                    <button
                      type="button"
                      className="ap-ghost-btn"
                      onClick={() => void rank()}
                      disabled={busy !== null}
                      title="Match the resumes again"
                    >
                      <Icon name="refresh" />
                      {busy === "match" ? "Ranking…" : "Re-rank"}
                    </button>
                  </div>
                </div>
                <div className="ap-select-wrap">
                  <select
                    id="ap-resume-select"
                    className="ap-select"
                    value={run.selectedDocumentId ?? ""}
                    onChange={(event) => void choose(event.target.value)}
                    disabled={busy !== null}
                    aria-label="Choose a resume"
                  >
                    <option value="" disabled>
                      Choose a resume
                    </option>
                    {run.results.map((result: ResumeMatchDto) => (
                      <option key={result.documentId} value={result.documentId}>
                        {result.baseName} · {result.score.toFixed(1)} ({result.band.toLowerCase()})
                      </option>
                    ))}
                  </select>
                </div>
                {selected && (
                  <div className="ap-meter" aria-hidden>
                    <span
                      className={selected.band.toLowerCase()}
                      style={{ width: `${Math.max(3, Math.min(100, selected.score))}%` }}
                    />
                  </div>
                )}
                {selected && run.createdAt && (
                  <p className="ap-hint">
                    Saved match from {new Date(run.createdAt).toLocaleString()}.
                  </p>
                )}
                {!selected && <p className="ap-hint">Choose a resume to unlock autofill.</p>}
              </section>
            )}

            {jobId && !run && (
              <section className="ap-card ap-cta">
                <div className="ap-cta-top">
                  <div className="ap-cta-icon">
                    <Icon name="sparkles" />
                  </div>
                  <div className="ap-cta-copy">
                    <strong>Match your best resume</strong>
                    <p>Rank parsed resumes against this posting.</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="ap-btn ap-btn-primary ap-cta-btn"
                  onClick={() => void rank()}
                  disabled={busy !== null}
                >
                  {busy === "match" ? (
                    <>
                      <span className="ap-spinner" />
                      Ranking…
                    </>
                  ) : (
                    "Find best resume"
                  )}
                </button>
              </section>
            )}

            {jobId && run && run.results.length === 0 && (
              <div className="ap-empty">
                <div className="ap-empty-icon">
                  <Icon name="file" />
                </div>
                <strong>No parsed resumes yet</strong>
                <p>Scan your resume folder in Settings, then come back here.</p>
              </div>
            )}

            {tailorResult && (
              <section className="ap-card ap-resume">
                <div className="ap-resume-head">
                  <span className="ap-label">Tailored resume</span>
                  <span className="ap-band strong">Review</span>
                </div>
                <p className="ap-hint">{tailorResult.document.baseName}</p>
                {tailorResult.diff.summary && (
                  <div>
                    <strong>Summary</strong>
                    <p className="ap-hint">Before: {tailorResult.diff.summary.before}</p>
                    <p className="ap-hint">After: {tailorResult.diff.summary.after}</p>
                  </div>
                )}
                {tailorResult.diff.bullets.map((item) => (
                  <div key={item.experienceIndex}>
                    <strong>
                      {item.title} — {item.company}
                    </strong>
                    {item.before.length > 0 && (
                      <p className="ap-hint">Before: {item.before.join(" ")}</p>
                    )}
                    <p className="ap-hint">After: {item.after.join(" ")}</p>
                  </div>
                ))}
                {tailorResult.diff.skillsReordered && (
                  <p className="ap-hint">Skills were reordered for this job.</p>
                )}
                <div className="ap-actions-row">
                  <button
                    type="button"
                    className="ap-btn ap-btn-primary ap-grow"
                    onClick={() => void applyTailored()}
                    disabled={busy !== null}
                  >
                    {busy === "tailor" ? "Applying…" : "Use tailored resume"}
                  </button>
                  <button
                    type="button"
                    className="ap-btn ap-btn-secondary"
                    onClick={() => void exportTailoredPdf()}
                    disabled={busy !== null || pdfExported}
                  >
                    {pdfExported ? "PDF ready" : busy === "tailor" ? "Exporting…" : "Export PDF"}
                  </button>
                  <button
                    type="button"
                    className="ap-btn ap-btn-secondary"
                    onClick={discardTailored}
                    disabled={busy !== null}
                  >
                    Keep original
                  </button>
                </div>
              </section>
            )}

            {plan && (
              <>
                {fillResult && (
                  <div
                    className={`ap-alert ${fillFailed ? "ap-alert-error" : "ap-alert-success"}`}
                    role={fillFailed ? "alert" : "status"}
                  >
                    <Icon name={fillFailed ? "alert" : "check"} />
                    <div>
                      {fillFailed ? (
                        <>
                          <strong>Some fields need attention</strong>
                          <p>
                            {fillResult.failed > 0 &&
                              `${fillResult.failed} field${fillResult.failed === 1 ? "" : "s"} could not be filled.`}
                            {fillResult.fileOk === false &&
                              " Resume upload failed — attach it yourself."}
                          </p>
                          {failedFillFields.length > 0 && (
                            <p className="ap-alert-detail">
                              Check on the page: {failedFillFields.join(", ")}
                            </p>
                          )}
                        </>
                      ) : (
                        <>
                          <strong>Page filled</strong>
                          <p>
                            Filled {fillResult.filled} field{fillResult.filled === 1 ? "" : "s"}. Check
                            the page before you submit.
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {gateCount > 0 && (
                  <div className="ap-alert ap-alert-warn">
                    <Icon name="alert" />
                    <div>
                      <strong>Before you submit</strong>
                      <p>
                        {requiredGaps.length} required field
                        {requiredGaps.length === 1 ? "" : "s"} still need
                        {requiredGaps.length === 1 ? "s" : ""} your input
                        {fileFailed ? " and the resume upload failed" : ""}. Nothing has been
                        submitted.
                      </p>
                    </div>
                  </div>
                )}

                <div className="ap-tabs" role="tablist" aria-label="Form answers">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "fill"}
                    className={`ap-tab${tab === "fill" ? " active" : ""}`}
                    onClick={() => setTab("fill")}
                  >
                    Will fill
                    <span className="ap-tab-count">{plan.fields.length}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "needs"}
                    className={`ap-tab${tab === "needs" ? " active" : ""}`}
                    onClick={() => setTab("needs")}
                  >
                    Needs you
                    <span className={`ap-tab-count${unresolved.length > 0 ? " info" : ""}`}>
                      {unresolved.length}
                    </span>
                  </button>
                </div>

                {tab === "fill" && (
                  <section className="ap-card ap-list-card">
                    <div className="ap-summary-row">
                      <span className="ap-sum-pill ok">{plan.counts.filled} from profile</span>
                      {plan.counts.needsReview > 0 && (
                        <span className="ap-sum-pill warn">{plan.counts.needsReview} to review</span>
                      )}
                    </div>
                    {plan.fields.length === 0 ? (
                      <p className="ap-hint">No answers are ready yet. Check the “Needs you” tab.</p>
                    ) : (
                      <div className="ap-field-list">
                        {visibleFields.map((field) => (
                          <div
                            key={field.fieldId}
                            className={`ap-field-row${field.requiresReview ? " ap-field-review" : ""}`}
                          >
                            <div className="ap-field-main">
                              <span className="ap-field-label" title={field.label}>
                                {field.label}
                              </span>
                              <span
                                className="ap-field-value"
                                title={field.type === "file" ? "Resume file" : field.value ?? ""}
                              >
                                {field.type === "file"
                                  ? "Resume file"
                                  : shorten(field.value ?? "", 140)}
                              </span>
                            </div>
                            <span className={`ap-source ${field.source}`}>
                              {field.requiresReview ? "review" : SOURCE_LABEL[field.source]}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {plan.fields.length > 6 && (
                      <button
                        type="button"
                        className="ap-link"
                        onClick={() => setShowAll((value) => !value)}
                      >
                        {showAll ? "Show fewer" : `Show all ${plan.fields.length} fields`}
                      </button>
                    )}
                  </section>
                )}

                {tab === "needs" && (
                  <section className="ap-card ap-list-card">
                    {unresolved.length === 0 ? (
                      <p className="ap-hint">
                        Every field on this form has an answer. Review the page before you submit.
                      </p>
                    ) : (
                      <>
                        <p className="ap-hint">
                          Fill these directly on the page yourself before you submit.
                        </p>
                        <button
                          type="button"
                          className="ap-link"
                          onClick={() => void send({ type: MESSAGES.openSettings, hash: "#answers" })}
                        >
                          Open autofill answers
                        </button>
                        <div className="ap-needs-list">
                          {visibleUnresolved.map((field) => (
                            <div key={field.fieldId} className="ap-need-row">
                              <span className="ap-need-label">{field.label}</span>
                              <span className="ap-need-tags">
                                <span className="ap-kind">{fieldKind(field.type)}</span>
                                {field.required ? (
                                  <span className="ap-req">Required</span>
                                ) : (
                                  <span className="ap-opt">Optional</span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                        {unresolved.length > 6 && (
                          <button
                            type="button"
                            className="ap-link"
                            onClick={() => setShowAllUnresolved((value) => !value)}
                          >
                            {showAllUnresolved
                              ? "Show fewer"
                              : `Show all ${unresolved.length} fields`}
                          </button>
                        )}
                      </>
                    )}
                  </section>
                )}

                {plan.warnings.length > 0 && (
                  <div className="ap-warnings">
                    <Icon name="info" />
                    <ul>
                      {plan.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>

          {plan && (
            <footer className="ap-foot">
              <div className="ap-actions-row">
                <button
                  type="button"
                  className="ap-btn ap-btn-primary ap-grow"
                  onClick={() => void fill()}
                  disabled={busy !== null || plan.fields.length === 0}
                >
                  {busy === "fill" ? (
                    <>
                      <span className="ap-spinner" />
                      Waiting for review…
                    </>
                  ) : (
                    <>
                      <Icon name="check" />
                      Review &amp; fill
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="ap-btn ap-btn-icon"
                  onClick={() => void scan()}
                  disabled={busy !== null}
                  title="Rescan page"
                  aria-label="Rescan page"
                >
                  <Icon name="refresh" />
                </button>
                <button
                  type="button"
                  className="ap-btn ap-btn-icon"
                  onClick={resetPlan}
                  disabled={busy !== null}
                  title="Clear plan"
                  aria-label="Clear plan"
                >
                  <Icon name="trash" />
                </button>
              </div>
              <p className="ap-foot-hint">Nothing submits automatically. You stay in control.</p>
            </footer>
          )}
        </aside>
      )}
    </div>
  );
}

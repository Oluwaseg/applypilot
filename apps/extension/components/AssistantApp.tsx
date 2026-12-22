import { useCallback, useEffect, useRef, useState } from "react";
import { APP_NAME, MESSAGES, STORAGE_KEYS } from "@applypilot/constants";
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
import {
  detectFormFields,
  getReviewResult,
  isFrameFormSignal,
  pageHasApplicationForm,
  reviewAndFillForm,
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
  | "close"
  | "file"
  | "info"
  | "pin"
  | "refresh"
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
  }
}

export default function AssistantApp() {
  const [open, setOpen] = useState(false);
  const [formDetected, setFormDetected] = useState(false);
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
        const width = el?.offsetWidth ?? 110;
        const height = el?.offsetHeight ?? 40;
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

  return (
    <div className="ap-root">
      <style>{STYLES}</style>

      {!open && formDetected && (
        <button
          ref={launcherRef}
          type="button"
          className={`ap-launcher${pos ? " ap-placed" : ""}`}
          style={pos ? { left: pos.left, top: pos.top } : undefined}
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
          <span>{APP_NAME}</span>
        </button>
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
            <button
              type="button"
              className="ap-icon-btn"
              onClick={() => setOpen(false)}
              title="Close"
              aria-label="Close"
            >
              <Icon name="close" />
            </button>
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
                <div className="ap-job-eyebrow">
                  <span className="ap-job-dot" />
                  Current application
                </div>
                <h1 className="ap-job-title">{job.title}</h1>
                <div className="ap-job-meta">
                  <span className="ap-meta-item">
                    <Icon name="briefcase" />
                    {job.company}
                  </span>
                  {job.location && (
                    <span className="ap-meta-item">
                      <Icon name="pin" />
                      {job.location}
                    </span>
                  )}
                </div>
              </section>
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

            {jobId && job && (
              <section className="ap-card ap-resume">
                <div className="ap-resume-head">
                  <span className="ap-label">Application</span>
                  {application && <span className="ap-band">{application.status}</span>}
                </div>
                <select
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
                {application?.appliedAt && (
                  <p className="ap-hint">Applied on {new Date(application.appliedAt).toLocaleDateString()}</p>
                )}
                {!application && (
                  <p className="ap-hint">Choose a status to start tracking this application.</p>
                )}
              </section>
            )}

            {jobId && !job && !error && (
              <div className="ap-card ap-skeleton">Loading captured job…</div>
            )}

            {jobId && run && run.results.length > 0 && (
              <section className="ap-card ap-resume">
                <div className="ap-resume-head">
                  <span className="ap-label">Resume</span>
                  <div className="ap-resume-tools">
                    {selected && (
                      <span className={`ap-band ${selected.band.toLowerCase()}`}>
                        {selected.score.toFixed(1)} · {selected.band.toLowerCase()}
                      </span>
                    )}
                    <button
                      type="button"
                      className="ap-mini-btn"
                      onClick={() => void rank()}
                      disabled={busy !== null}
                      title="Match the resumes again"
                    >
                      <Icon name="refresh" />
                      {busy === "match" ? "Ranking…" : "Re-rank"}
                    </button>
                  </div>
                </div>
                {run.createdAt && (
                  <p className="ap-hint">
                    Saved match from {new Date(run.createdAt).toLocaleString()}.
                  </p>
                )}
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
                {!selected && <p className="ap-hint">Choose a resume to unlock autofill.</p>}
              </section>
            )}

            {jobId && !run && (
              <section className="ap-card ap-cta">
                <div className="ap-cta-icon">
                  <Icon name="sparkles" />
                </div>
                <div className="ap-cta-copy">
                  <strong>Match your best resume</strong>
                  <p>Rank parsed resumes against this job.</p>
                </div>
                <button
                  type="button"
                  className="ap-btn ap-btn-secondary ap-cta-btn"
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

            {selected && !plan && !tailorResult && (
              <button
                type="button"
                className="ap-btn ap-btn-secondary ap-scan-btn"
                onClick={() => void tailor()}
                disabled={busy !== null}
              >
                {busy === "tailor" ? (
                  <span className="ap-scan-inner">
                    <span className="ap-spinner" />
                    Tailoring…
                  </span>
                ) : (
                  <span className="ap-scan-inner">
                    <Icon name="sparkles" />
                    Tailor resume for this job
                  </span>
                )}
              </button>
            )}

            {selected && !plan && (
              <button
                type="button"
                className="ap-btn ap-btn-primary ap-scan-btn"
                onClick={() => void scan()}
                disabled={busy !== null}
              >
                {busy === "scan" ? (
                  <span className="ap-scan-inner">
                    <span className="ap-spinner" />
                    Reading the form and drafting answers…
                  </span>
                ) : (
                  <>
                    <span className="ap-scan-inner">
                      <Icon name="sparkles" />
                      Autofill this application
                    </span>
                    <span className="ap-scan-sub">
                      Reads fields and drafts answers for your review
                    </span>
                  </>
                )}
              </button>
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

const STYLES = `
  :host { all: initial; }
  .ap-root {
    position: fixed;
    inset: 0;
    z-index: 2147483646;
    pointer-events: none;
    font: 13px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #0b1220;
    -webkit-font-smoothing: antialiased;
  }
  .ap-root *, .ap-root *::before, .ap-root *::after { box-sizing: border-box; }
  .ap-root button, .ap-root select, .ap-root input, .ap-root textarea { font: inherit; }
  .ap-root svg { display: block; }

  /* Launcher */
  .ap-launcher {
    position: fixed;
    right: 18px;
    top: 18px;
    pointer-events: auto;
    z-index: 2147483647;
    touch-action: none;
    user-select: none;
    display: flex;
    align-items: center;
    gap: 9px;
    height: 46px;
    padding: 0 17px 0 7px;
    border: 1px solid rgba(37, 99, 235, 0.18);
    border-radius: 999px;
    background: #ffffff;
    color: #0b1220;
    font: 700 13px/1 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    letter-spacing: -0.01em;
    cursor: pointer;
    box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
    transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
  }
  .ap-launcher:hover {
    transform: translateY(-1px);
    border-color: rgba(37, 99, 235, 0.35);
    box-shadow: 0 16px 36px rgba(15, 23, 42, 0.22), 0 3px 8px rgba(15, 23, 42, 0.1);
  }
  .ap-launcher.ap-placed { right: auto; top: auto; }
  .ap-launcher-mark {
    width: 32px;
    height: 32px;
    border-radius: 999px;
    overflow: hidden;
    background: #1d4ed8;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    box-shadow: 0 2px 6px rgba(37, 99, 235, 0.3);
  }
  .ap-launcher-mark img { width: 100%; height: 100%; display: block; object-fit: cover; }

  /* Panel */
  .ap-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    pointer-events: auto;
    z-index: 2147483647;
    width: min(408px, 100vw);
    display: flex;
    flex-direction: column;
    background: #f3f6fb;
    color: #0b1220;
    border-left: 1px solid #dfe6f0;
    box-shadow: -24px 0 64px rgba(2, 6, 23, 0.18);
    animation: apPanelIn 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .ap-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 14px 16px;
    background: linear-gradient(180deg, #ffffff 0%, #fbfdff 100%);
    border-bottom: 1px solid #e3e9f2;
  }
  .ap-brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
  .ap-logo {
    width: 38px;
    height: 38px;
    border-radius: 11px;
    overflow: hidden;
    background: #1d4ed8;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    box-shadow: 0 4px 12px rgba(37, 99, 235, 0.28), 0 0 0 1px rgba(15, 23, 42, 0.04);
  }
  .ap-logo img { width: 100%; height: 100%; display: block; object-fit: cover; }
  .ap-brand-text { min-width: 0; }
  .ap-brand-name { font-size: 15px; font-weight: 750; letter-spacing: -0.02em; line-height: 1.2; color: #0b1220; }
  .ap-status {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 3px;
    font-size: 11px;
    font-weight: 500;
    color: #64748b;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ap-dot { width: 7px; height: 7px; border-radius: 50%; background: #cbd5e1; flex-shrink: 0; }
  .ap-dot.ok { background: #22c55e; box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.16); }
  .ap-dot.bad { background: #ef4444; box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.14); }
  .ap-dot.warn { background: #f59e0b; box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.16); }
  .ap-sep { width: 3px; height: 3px; border-radius: 50%; background: #cbd5e1; flex-shrink: 0; }
  .ap-ws { overflow: hidden; text-overflow: ellipsis; color: #475569; font-weight: 600; }
  .ap-icon-btn {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    border: 1px solid transparent;
    background: transparent;
    color: #64748b;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s, color 0.15s, border-color 0.15s;
  }
  .ap-icon-btn:hover { background: #f1f5f9; border-color: #e2e8f0; color: #0b1220; }
  .ap-icon-btn svg { width: 16px; height: 16px; }

  .ap-body {
    flex: 1;
    overflow-y: auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .ap-body::-webkit-scrollbar { width: 9px; }
  .ap-body::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 999px; border: 2px solid #f3f6fb; }
  .ap-body::-webkit-scrollbar-track { background: transparent; }

  .ap-card {
    background: #ffffff;
    border: 1px solid #e3e9f2;
    border-radius: 14px;
    padding: 14px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03), 0 6px 16px -12px rgba(15, 23, 42, 0.14);
  }
  .ap-skeleton { text-align: center; color: #64748b; font-size: 12px; padding: 20px 14px; }

  /* Job card */
  .ap-job {
    position: relative;
    padding: 15px 16px 15px 18px;
    border-radius: 14px;
    background: #ffffff;
    border: 1px solid #e3e9f2;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03), 0 8px 20px -14px rgba(15, 23, 42, 0.2);
    overflow: hidden;
  }
  .ap-job::before {
    content: "";
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    background: linear-gradient(180deg, #3b82f6, #1d4ed8 55%, #10b981);
  }
  .ap-job-eyebrow {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    color: #1d4ed8;
  }
  .ap-job-dot { width: 5px; height: 5px; border-radius: 50%; background: #3b82f6; }
  .ap-job-title {
    margin: 5px 0 7px;
    font-size: 16px;
    line-height: 1.28;
    font-weight: 750;
    letter-spacing: -0.02em;
    color: #0b1220;
  }
  .ap-job-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 5px 12px;
    font-size: 12px;
    color: #475569;
    font-weight: 500;
  }
  .ap-meta-item { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
  .ap-meta-item svg { width: 13px; height: 13px; color: #94a3b8; flex-shrink: 0; }

  .ap-label {
    font-size: 10.5px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #64748b;
  }
  .ap-resume { display: flex; flex-direction: column; gap: 8px; }
  .ap-resume-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .ap-resume-tools { display: flex; align-items: center; gap: 6px; }
  .ap-hint { margin: 0; font-size: 11.5px; color: #64748b; line-height: 1.5; }
  .ap-select-wrap { position: relative; }
  .ap-select-wrap::after {
    content: "";
    position: absolute;
    right: 13px;
    top: 50%;
    width: 6px;
    height: 6px;
    border-right: 1.8px solid #64748b;
    border-bottom: 1.8px solid #64748b;
    transform: translateY(-70%) rotate(45deg);
    pointer-events: none;
  }
  .ap-select {
    width: 100%;
    appearance: none;
    -webkit-appearance: none;
    padding: 10px 34px 10px 12px;
    border: 1px solid #d5dde9;
    border-radius: 10px;
    background: #ffffff;
    color: #0b1220;
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.4;
    cursor: pointer;
    outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .ap-select:hover:not(:disabled) { border-color: #94a3b8; }
  .ap-select:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14); }
  .ap-select:disabled { opacity: 0.6; cursor: default; }
  .ap-band {
    flex-shrink: 0;
    font-size: 10px;
    font-weight: 750;
    letter-spacing: 0.02em;
    padding: 3px 9px;
    border-radius: 999px;
    background: #e0e7ff;
    color: #3730a3;
    text-transform: capitalize;
  }
  .ap-band.weak { background: #fef3c7; color: #92400e; }
  .ap-band.medium { background: #e0f2fe; color: #075985; }
  .ap-band.strong { background: #dcfce7; color: #166534; }
  .ap-mini-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 9px;
    border: 1px solid #d5dde9;
    border-radius: 8px;
    background: #ffffff;
    color: #1d4ed8;
    font: 650 11px/1 Inter, ui-sans-serif, system-ui, sans-serif;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }
  .ap-mini-btn:hover:not(:disabled) { background: #eff6ff; border-color: #bfdbfe; }
  .ap-mini-btn:disabled { opacity: 0.55; cursor: default; }
  .ap-mini-btn svg { width: 12px; height: 12px; }

  /* Alerts */
  .ap-alert {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 11px 12px;
    border: 1px solid transparent;
    border-radius: 12px;
    font-size: 12px;
    line-height: 1.5;
  }
  .ap-alert > svg { width: 16px; height: 16px; flex-shrink: 0; margin-top: 1px; }
  .ap-alert strong { display: block; margin-bottom: 2px; font-size: 12.5px; font-weight: 700; }
  .ap-alert p { margin: 0; }
  .ap-alert code { font-size: 11px; padding: 1px 5px; border-radius: 5px; background: rgba(15, 23, 42, 0.07); }
  .ap-alert-detail { margin-top: 5px !important; font-size: 11.5px; opacity: 0.9; overflow-wrap: anywhere; }
  .ap-alert-error { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
  .ap-alert-success { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
  .ap-alert-warn { background: #fffbeb; border-color: #fde68a; color: #92400e; }
  .ap-alert-info { background: #eff6ff; border-color: #bfdbfe; color: #1e40af; }

  /* Empty states and CTA */
  .ap-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 28px 20px;
    text-align: center;
    background: #ffffff;
    border: 1px dashed #cbd5e1;
    border-radius: 14px;
  }
  .ap-empty-icon {
    width: 42px;
    height: 42px;
    margin-bottom: 2px;
    border-radius: 12px;
    background: #eff6ff;
    color: #1d4ed8;
    display: grid;
    place-items: center;
  }
  .ap-empty-icon svg { width: 20px; height: 20px; }
  .ap-empty strong { font-size: 13px; font-weight: 700; }
  .ap-empty p { margin: 0; font-size: 11.5px; color: #64748b; line-height: 1.5; }

  .ap-cta { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .ap-cta-icon {
    width: 38px;
    height: 38px;
    border-radius: 11px;
    background: #eff6ff;
    color: #1d4ed8;
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .ap-cta-icon svg { width: 18px; height: 18px; }
  .ap-cta-copy { flex: 1; min-width: 120px; }
  .ap-cta-copy strong { display: block; font-size: 13px; font-weight: 700; }
  .ap-cta-copy p { margin: 1px 0 0; font-size: 11.5px; color: #64748b; }
  .ap-cta-btn { width: 100%; }

  /* Buttons */
  .ap-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 40px;
    padding: 0 14px;
    border: 1px solid transparent;
    border-radius: 10px;
    font: 650 12.5px/1 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    cursor: pointer;
    white-space: nowrap;
    transition: transform 0.12s, box-shadow 0.15s, background 0.15s, border-color 0.15s, opacity 0.15s;
  }
  .ap-btn svg { width: 15px; height: 15px; }
  .ap-btn:disabled { opacity: 0.55; cursor: default; }
  .ap-btn:active:not(:disabled) { transform: translateY(1px); }
  .ap-btn-primary {
    background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
    color: #fff;
    box-shadow: 0 4px 14px rgba(37, 99, 235, 0.28);
  }
  .ap-btn-primary:hover:not(:disabled) { box-shadow: 0 6px 18px rgba(37, 99, 235, 0.36); }
  .ap-btn-secondary { background: #ffffff; border-color: #d5dde9; color: #1d4ed8; }
  .ap-btn-secondary:hover:not(:disabled) { background: #eff6ff; border-color: #bfdbfe; }
  .ap-btn-icon {
    width: 40px;
    padding: 0;
    flex-shrink: 0;
    background: #ffffff;
    border-color: #d5dde9;
    color: #475569;
  }
  .ap-btn-icon:hover:not(:disabled) { background: #f8fafc; color: #0b1220; }
  .ap-grow { flex: 1; }
  .ap-scan-btn {
    width: 100%;
    height: auto;
    min-height: 58px;
    padding: 11px 15px;
    flex-direction: column;
    gap: 4px;
    font-size: 13.5px;
    border-radius: 12px;
  }
  .ap-scan-inner { display: inline-flex; align-items: center; gap: 8px; }
  .ap-scan-sub { font-size: 11px; font-weight: 500; opacity: 0.86; }
  .ap-spinner {
    display: inline-block;
    width: 13px;
    height: 13px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: apSpin 0.7s linear infinite;
  }

  /* Tabs */
  .ap-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 4px;
    background: #e5ecf6;
    border-radius: 12px;
  }
  .ap-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 36px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: #475569;
    font-size: 12px;
    font-weight: 650;
    cursor: pointer;
    transition: background 0.15s, color 0.15s, box-shadow 0.15s;
  }
  .ap-tab:hover { color: #0b1220; }
  .ap-tab.active {
    background: #ffffff;
    color: #1d4ed8;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
  }
  .ap-tab-count {
    min-width: 21px;
    padding: 1px 7px;
    border-radius: 999px;
    background: #dbe3ee;
    color: #475569;
    font-size: 10.5px;
    font-weight: 750;
    text-align: center;
  }
  .ap-tab.active .ap-tab-count { background: #dbeafe; color: #1d4ed8; }
  .ap-tab-count.info { background: #fef3c7; color: #92400e; }

  /* Answer lists */
  .ap-list-card { display: flex; flex-direction: column; gap: 10px; }
  .ap-summary-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .ap-sum-pill {
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 750;
    letter-spacing: 0.01em;
  }
  .ap-sum-pill.ok { background: #dbeafe; color: #1d4ed8; }
  .ap-sum-pill.warn { background: #fef3c7; color: #92400e; }

  .ap-field-list { display: flex; flex-direction: column; gap: 7px; }
  .ap-field-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 11px;
    background: #f8fafc;
    border: 1px solid #e8eef5;
    border-radius: 10px;
    transition: border-color 0.15s, background 0.15s;
  }
  .ap-field-row:hover { border-color: #d5dde9; background: #ffffff; }
  .ap-field-row.ap-field-review { background: #fffbeb; border-color: #fde68a; }
  .ap-field-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .ap-field-label {
    font-size: 11px;
    font-weight: 600;
    color: #64748b;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ap-field-value {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: 12.5px;
    font-weight: 600;
    color: #0b1220;
    overflow-wrap: anywhere;
  }
  .ap-source {
    flex-shrink: 0;
    padding: 3px 7px;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 750;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .ap-source.rules { background: #dbeafe; color: #1d4ed8; }
  .ap-source.template { background: #e0e7ff; color: #3730a3; }
  .ap-source.ai { background: #fef3c7; color: #92400e; }
  .ap-field-review .ap-source { background: #fde68a; color: #92400e; }

  .ap-needs-list { display: flex; flex-direction: column; gap: 7px; }
  .ap-need-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 11px;
    background: #f8fafc;
    border: 1px solid #e8eef5;
    border-radius: 10px;
  }
  .ap-need-label { font-size: 12px; line-height: 1.45; color: #1e293b; font-weight: 550; }
  .ap-need-tags { display: flex; align-items: center; gap: 4px; flex-shrink: 0; flex-wrap: wrap; justify-content: flex-end; }
  .ap-kind {
    padding: 3px 7px;
    border-radius: 999px;
    background: #eef2f7;
    color: #475569;
    font-size: 9px;
    font-weight: 750;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .ap-req {
    flex-shrink: 0;
    padding: 3px 7px;
    border-radius: 999px;
    background: #fee2e2;
    color: #b91c1c;
    font-size: 9px;
    font-weight: 750;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .ap-opt {
    flex-shrink: 0;
    padding: 3px 7px;
    border-radius: 999px;
    background: #eef2f7;
    color: #64748b;
    font-size: 9px;
    font-weight: 750;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .ap-link {
    align-self: flex-start;
    padding: 2px 0;
    border: none;
    background: none;
    color: #1d4ed8;
    font: 650 11.5px/1.3 Inter, ui-sans-serif, system-ui, sans-serif;
    cursor: pointer;
  }
  .ap-link:hover { text-decoration: underline; }

  .ap-warnings {
    display: flex;
    gap: 9px;
    padding: 10px 12px;
    border-radius: 12px;
    background: #fffbeb;
    border: 1px solid #fde68a;
    color: #92400e;
    font-size: 11.5px;
    line-height: 1.5;
  }
  .ap-warnings > svg { width: 15px; height: 15px; flex-shrink: 0; margin-top: 1px; }
  .ap-warnings ul { margin: 0; padding-left: 16px; }
  .ap-warnings li + li { margin-top: 2px; }

  .ap-foot {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px 13px;
    background: #ffffff;
    border-top: 1px solid #e3e9f2;
    box-shadow: 0 -8px 24px -20px rgba(15, 23, 42, 0.25);
  }
  .ap-actions-row { display: flex; gap: 8px; }
  .ap-foot-hint { margin: 0; text-align: center; font-size: 10.5px; color: #64748b; }

  @keyframes apSpin { to { transform: rotate(360deg); } }
  @keyframes apPanelIn {
    from { transform: translateX(20px); opacity: 0.6; }
    to { transform: translateX(0); opacity: 1; }
  }
`;

import { useState } from "react";
import { MESSAGES, STORAGE_KEYS } from "@applypilot/constants";
import type {
  JobCaptureResultDto,
  JobExtractResponseDto,
  JobSnapshotInput,
} from "@applypilot/shared-types";
import type { RequestResult } from "../../lib/api";
import MatchPanel from "./MatchPanel";

function send<T>(message: unknown): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

interface Draft {
  url: string;
  title: string;
  company: string;
  location: string;
  employmentType: string;
  descriptionText: string;
  externalJobId: string;
  source: JobSnapshotInput["source"];
}

function draftFromSnapshot(snapshot: JobSnapshotInput): Draft {
  return {
    url: snapshot.url,
    title: snapshot.title,
    company: snapshot.company,
    location: snapshot.location ?? "",
    employmentType: snapshot.employmentType ?? "",
    descriptionText: snapshot.descriptionText,
    externalJobId: snapshot.externalJobId ?? "",
    source: snapshot.source,
  };
}

function blankDraft(url: string): Draft {
  return {
    url,
    title: "",
    company: "",
    location: "",
    employmentType: "",
    descriptionText: "",
    externalJobId: "",
    source: "manual",
  };
}

function matchLabel(matchedBy: JobCaptureResultDto["matchedBy"]): string {
  switch (matchedBy) {
    case "externalJobId":
      return "the ATS job ID";
    case "canonicalUrl":
      return "the canonical URL";
    case "fingerprint":
      return "the company, title and location";
    default:
      return "";
  }
}

function Icon({ name }: { name: "file" | "check" | "sparkle" | "doc" }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  if (name === "check") {
    return (
      <svg {...common}>
        <path d="M20 6 9 17l-5-5" />
      </svg>
    );
  }
  if (name === "sparkle") {
    return (
      <svg {...common}>
        <path d="m12 3-1.9 5.1L5 10l5.1 1.9L12 17l1.9-5.1L19 10l-5.1-1.9L12 3Z" />
        <path d="M5 3v4M3 5h4M19 17v4M17 19h4" />
      </svg>
    );
  }
  if (name === "doc") {
    return (
      <svg {...common}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
        <path d="M14 2v6h6M8 13h8M8 17h5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" />
    </svg>
  );
}

export default function JobCapture() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [extracted, setExtracted] = useState(false);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<JobCaptureResultDto | null>(null);

  function update(patch: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  async function readPage() {
    setBusy("read");
    setError(null);
    setNotice(null);
    setResult(null);

    const response = await send<JobExtractResponseDto>({ type: MESSAGES.jobExtract });
    setBusy(null);

    if (!response.ok || !response.snapshot) {
      setDraft(blankDraft(response.url));
      setExtracted(false);
      setError(response.error ?? "Could not read this page. Enter the details below.");
      return;
    }

    setDraft(draftFromSnapshot(response.snapshot));
    setExtracted(true);
    const hasDetails =
      Boolean(response.snapshot.title.trim()) && Boolean(response.snapshot.company.trim());
    const hasDescription = response.snapshot.descriptionText.trim().length >= 100;
    if (!hasDetails) {
      setError("Some details could not be read. Fill them in before saving.");
    } else if (!hasDescription) {
      setNotice("The page had little text. Paste the posting text for better matching.");
    }
  }

  async function startManual() {
    setError(null);
    setNotice(null);
    setResult(null);

    let url = draft?.url ?? "";
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      url = tab?.url ?? url;
    } catch {
      // The URL field is editable if the tab is not readable.
    }
    setDraft(blankDraft(url));
    setExtracted(false);
  }

  function reset() {
    setDraft(null);
    setResult(null);
    setError(null);
    setNotice(null);
    setExtracted(false);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft) return;
    if (!draft.title.trim() || !draft.company.trim()) {
      setError("Job title and company are required.");
      return;
    }
    setBusy("save");
    setError(null);
    setNotice(null);

    const snapshot: JobSnapshotInput = {
      url: draft.url.trim(),
      title: draft.title.trim(),
      company: draft.company.trim(),
      location: draft.location.trim() || null,
      employmentType: draft.employmentType.trim() || null,
      descriptionText: draft.descriptionText,
      externalJobId: draft.externalJobId.trim() || null,
      source: extracted ? draft.source : "manual",
    };

    const response = await send<RequestResult<JobCaptureResultDto>>({
      type: MESSAGES.jobCapture,
      snapshot,
    });
    setBusy(null);

    if (!response.ok || !response.data) {
      setError(response.error ?? "Could not save this job");
      return;
    }

    setResult(response.data);
    setDraft(null);
    setNotice(null);
    await chrome.storage.local.set({ [STORAGE_KEYS.lastJobId]: response.data.job.id });
  }

  return (
    <section className="card capture">
      {!draft && !result && (
        <>
          <div className="capture-intro">
            <span className="capture-icon">
              <Icon name="doc" />
            </span>
            <div>
              <h2>Capture this job</h2>
              <p className="muted">
                Read the title, company and description from this tab.
              </p>
            </div>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary grow"
              onClick={() => void readPage()}
              disabled={busy !== null}
            >
              {busy === "read" ? "Reading page…" : "Read this page"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void startManual()}
              disabled={busy !== null}
            >
              Enter manually
            </button>
          </div>
          {error && (
            <p className="error-note">
              <Icon name="sparkle" />
              {error}
            </p>
          )}
        </>
      )}

      {draft && (
        <form className="job-form" onSubmit={save}>
          <div className="draft-head">
            <span className={`tag ${extracted ? "tag-blue" : "tag-neutral"}`}>
              {extracted ? "Read from this page" : "Manual entry"}
            </span>
            <button type="button" className="link-btn" onClick={reset} disabled={busy !== null}>
              Cancel
            </button>
          </div>

          <div className="form-grid">
            <label className="field span-2">
              <span>Job title</span>
              <input
                value={draft.title}
                onChange={(event) => update({ title: event.target.value })}
                placeholder="e.g. Network Engineer"
                autoFocus={!draft.title}
              />
            </label>
            <label className="field">
              <span>Company</span>
              <input
                value={draft.company}
                onChange={(event) => update({ company: event.target.value })}
                placeholder="e.g. Acme"
              />
            </label>
            <label className="field">
              <span>Location</span>
              <input
                value={draft.location}
                onChange={(event) => update({ location: event.target.value })}
                placeholder="City, ST or Remote"
              />
            </label>
            <label className="field">
              <span>Employment type</span>
              <input
                value={draft.employmentType}
                onChange={(event) => update({ employmentType: event.target.value })}
                placeholder="Full-time"
              />
            </label>
            <label className="field">
              <span>Job URL</span>
              <input
                value={draft.url}
                onChange={(event) => update({ url: event.target.value })}
                placeholder="https://…"
                spellCheck={false}
              />
            </label>
          </div>

          <details className="desc-toggle">
            <summary>
              <span>Job description</span>
              <span className="muted small">{draft.descriptionText.length.toLocaleString()} chars</span>
            </summary>
            <textarea
              rows={5}
              value={draft.descriptionText}
              onChange={(event) => update({ descriptionText: event.target.value })}
              placeholder="Optional. Paste the posting text to improve matching."
            />
          </details>

          {error && (
            <p className="error-note">
              <Icon name="sparkle" />
              {error}
            </p>
          )}
          {notice && !error && <p className="muted small note-line">{notice}</p>}
          {extracted && !error && !notice && (
            <p className="muted small note-line">
              Check the details, then save. Nothing is saved until you confirm.
            </p>
          )}

          <div className="btn-row">
            <button
              type="submit"
              className="btn btn-primary grow"
              disabled={
                busy !== null ||
                draft.title.trim().length === 0 ||
                draft.company.trim().length === 0 ||
                draft.url.trim().length === 0
              }
            >
              {busy === "save" ? "Saving…" : "Save job"}
            </button>
            {!extracted && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void readPage()}
                disabled={busy !== null}
              >
                {busy === "read" ? "Reading…" : "Read page"}
              </button>
            )}
          </div>
        </form>
      )}

      {result && (
        <div className="capture-result">
          <div className={`banner ${result.duplicate ? "banner-warn" : "banner-ok"}`}>
            <Icon name="check" />
            <span>
              {result.duplicate
                ? `Already captured — matched ${matchLabel(result.matchedBy)}.`
                : "Job saved for this client."}
            </span>
          </div>

          <div className="job-summary">
            <span className="job-summary-logo" aria-hidden>
              {result.job.company.trim().charAt(0).toUpperCase() || "J"}
            </span>
            <div className="job-summary-text">
              <strong>{result.job.title}</strong>
              <span className="muted small">
                {result.job.company}
                {result.job.location ? ` · ${result.job.location}` : ""}
              </span>
            </div>
          </div>
          <p className="url-line" title={result.job.canonicalUrl}>
            {result.job.canonicalUrl}
          </p>

          {result.possibleDuplicates.length > 0 && (
            <div className="callout callout-warn">
              <strong>Possible duplicates</strong>
              <p className="muted small">
                Same company and title, different location. Kept separate.
              </p>
              <ul>
                {result.possibleDuplicates.map((job) => (
                  <li key={job.id}>
                    {job.title} · {job.company} · {job.location ?? "no location"}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <MatchPanel jobId={result.job.id} />

          <button type="button" className="btn btn-secondary btn-block" onClick={reset}>
            Capture another job
          </button>
        </div>
      )}
    </section>
  );
}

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
      setNotice(
        "The page had little text. Paste the posting text before saving for better matching.",
      );
    } else {
      setNotice("Check the details, then save.");
    }
  }

  async function startManual() {
    setError(null);
    setNotice("Enter the job details.");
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
    <section className="card">
      <h2>Job capture</h2>

      {!draft && !result && (
        <>
          <p className="muted">
            Turn the page you are on into a job record. Nothing is saved until you
            confirm.
          </p>
          <div className="row-buttons">
            <button type="button" onClick={() => void readPage()} disabled={busy !== null}>
              {busy === "read" ? "Reading…" : "Read this page"}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => void startManual()}
              disabled={busy !== null}
            >
              Enter manually
            </button>
          </div>
          {error && <p className="error">{error}</p>}
        </>
      )}

      {draft && (
        <form className="job-form" onSubmit={save}>
          <p className={`source-tag ${extracted ? "read" : "manual"}`}>
            {extracted ? "Read from this page" : "Manual entry"}
          </p>

          <div className="job-grid">
            <label>
              Job title *
              <input
                value={draft.title}
                onChange={(event) => update({ title: event.target.value })}
                placeholder="e.g. Network Engineer"
                autoFocus={!draft.title}
              />
            </label>
            <label>
              Company *
              <input
                value={draft.company}
                onChange={(event) => update({ company: event.target.value })}
                placeholder="e.g. Acme"
              />
            </label>
            <label>
              Location
              <input
                value={draft.location}
                onChange={(event) => update({ location: event.target.value })}
                placeholder="City, ST or Remote"
              />
            </label>
            <label>
              Employment type
              <input
                value={draft.employmentType}
                onChange={(event) => update({ employmentType: event.target.value })}
                placeholder="Full-time"
              />
            </label>
            <label className="wide">
              Job URL *
              <input
                value={draft.url}
                onChange={(event) => update({ url: event.target.value })}
                placeholder="https://…"
                spellCheck={false}
              />
            </label>
          </div>

          <details className="description">
            <summary>Description ({draft.descriptionText.length.toLocaleString()} chars)</summary>
            <textarea
              rows={5}
              value={draft.descriptionText}
              onChange={(event) => update({ descriptionText: event.target.value })}
              placeholder="Optional. Paste the posting text if you want matching to use it."
            />
          </details>

          {error && <p className="error">{error}</p>}
          {notice && <p className="muted small">{notice}</p>}

          <div className="row-buttons">
            <button
              type="submit"
              disabled={busy !== null || draft.title.trim().length === 0 || draft.company.trim().length === 0 || draft.url.trim().length === 0}
            >
              {busy === "save" ? "Saving…" : "Save job"}
            </button>
            <button type="button" className="ghost" onClick={reset} disabled={busy !== null}>
              Cancel
            </button>
            {!extracted && (
              <button
                type="button"
                className="ghost"
                onClick={() => void readPage()}
                disabled={busy !== null}
              >
                {busy === "read" ? "Reading…" : "Try reading again"}
              </button>
            )}
          </div>
        </form>
      )}

      {result && (
        <div className="job-result">
          <p className={`save-state ${result.duplicate ? "duplicate" : "new"}`}>
            {result.duplicate
              ? `Already captured — matched ${matchLabel(result.matchedBy)}.`
              : "Job saved for this client."}
          </p>

          <dl className="facts">
            <div>
              <dt>Title</dt>
              <dd>{result.job.title}</dd>
            </div>
            <div>
              <dt>Company</dt>
              <dd>{result.job.company}</dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>{result.job.location ?? "—"}</dd>
            </div>
          </dl>

          <div className="result">
            <span className="muted small">Canonical URL</span>
            <span>{result.job.canonicalUrl}</span>
            <span className="muted small">
              Source {result.job.source}
              {result.job.externalJobId ? ` · ID ${result.job.externalJobId}` : ""}
            </span>
          </div>

          {result.possibleDuplicates.length > 0 && (
            <div className="possible">
              <strong>Possible duplicates</strong>
              <p className="muted small">
                Same company and title, different location. Kept separate — merge or
                skip later if it is the same posting.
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

          <div className="row-buttons">
            <button type="button" onClick={reset}>
              Capture another
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

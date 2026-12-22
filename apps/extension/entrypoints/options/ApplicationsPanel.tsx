import { useCallback, useEffect, useState } from "react";
import type { ApplicationDto, DocumentDto, JobDto } from "@applypilot/shared-types";
import {
  listApplications,
  listDocuments,
  listJobs,
  saveApplication,
} from "../../lib/api";

const STATUS_OPTIONS = [
  "SAVED",
  "APPLIED",
  "INTERVIEW",
  "OFFER",
  "REJECTED",
  "WITHDRAWN",
] as const;

const STATUS_LABEL: Record<string, string> = {
  SAVED: "Saved",
  APPLIED: "Applied",
  INTERVIEW: "Interview",
  OFFER: "Offer",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

function formatDate(value: string): string {
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return value;
  }
}

export default function ApplicationsPanel() {
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [apps, setApps] = useState<Record<string, ApplicationDto>>({});
  const [docs, setDocs] = useState<Record<string, DocumentDto>>({});
  const [busy, setBusy] = useState<string | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");

  const load = useCallback(async () => {
    setBusy("load");
    setError(null);
    const [jobsResult, appsResult, docsResult] = await Promise.all([
      listJobs(),
      listApplications(),
      listDocuments(),
    ]);
    setBusy(null);
    if (!jobsResult.ok || !jobsResult.data) {
      setError(jobsResult.error ?? "Could not load jobs.");
      return;
    }
    const nextApps: Record<string, ApplicationDto> = {};
    if (appsResult.ok && appsResult.data) {
      for (const app of appsResult.data.items) nextApps[app.jobId] = app;
    }
    const nextDocs: Record<string, DocumentDto> = {};
    if (docsResult.ok && docsResult.data) {
      for (const doc of docsResult.data.items) nextDocs[doc.id] = doc;
    }
    setJobs(jobsResult.data.items);
    setApps(nextApps);
    setDocs(nextDocs);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleStatus(jobId: string, status: string) {
    setError(null);
    const result = await saveApplication(jobId, { status });
    if (!result.ok || !result.data) {
      setError(result.error ?? "Could not update status.");
      return;
    }
    setApps((current) => ({ ...current, [jobId]: result.data! }));
  }

  const visible = jobs.filter((job) => {
    if (filter === "all") return true;
    const status = apps[job.id]?.status ?? "SAVED";
    return status === filter;
  });

  return (
    <section className="card" id="applications">
      <header className="card-head">
        <div>
          <h2>Applications</h2>
          <p className="card-sub">
            Every job you captured, with its status. Change a status here and it is saved for
            this profile.
          </p>
        </div>
        <span className="count-pill">{jobs.length} jobs</span>
      </header>

      <div className="filter-row">
        <button
          type="button"
          className={`filter-chip${filter === "all" ? " active" : ""}`}
          onClick={() => setFilter("all")}
        >
          All
        </button>
        {STATUS_OPTIONS.map((status) => (
          <button
            key={status}
            type="button"
            className={`filter-chip${filter === status ? " active" : ""}`}
            onClick={() => setFilter(status)}
          >
            {STATUS_LABEL[status]}
          </button>
        ))}
      </div>

      {busy === "load" ? (
        <div className="loading-lines" aria-label="Loading applications">
          <span />
          <span />
          <span />
        </div>
      ) : visible.length === 0 ? (
        <p className="muted empty-line">No applications match this filter yet.</p>
      ) : (
        <ul className="app-list">
          {visible.map((job) => {
            const app = apps[job.id];
            const status = app?.status ?? "SAVED";
            const resume = app?.documentId ? docs[app.documentId]?.baseName : null;
            return (
              <li key={job.id} className="app-row">
                <div className="app-row-main">
                  <strong className="app-title">{job.title}</strong>
                  <span className="app-company">{job.company}</span>
                  <span className="app-meta">
                    {job.location ? `${job.location} · ` : ""}
                    Captured {formatDate(job.capturedAt)}
                    {resume ? ` · Resume: ${resume}` : ""}
                  </span>
                </div>
                <div className="app-row-actions">
                  <a
                    className="btn btn-secondary btn-xs"
                    href={job.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open
                  </a>
                  <select
                    value={status}
                    onChange={(event) => void handleStatus(job.id, event.target.value)}
                    aria-label={`Status for ${job.title}`}
                  >
                    {STATUS_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {STATUS_LABEL[option]}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p className="error-note" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

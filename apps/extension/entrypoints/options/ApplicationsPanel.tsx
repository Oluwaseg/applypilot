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

  function isFollowUp(app: ApplicationDto | undefined): boolean {
    if (!app) return false;
    const now = Date.now();
    if (app.followUpAt) return new Date(app.followUpAt).getTime() <= now;
    if (app.status === "APPLIED" && app.appliedAt) {
      return now - new Date(app.appliedAt).getTime() >= 7 * 24 * 60 * 60 * 1000;
    }
    return false;
  }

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

  async function handleUpdate(jobId: string, patch: Partial<ApplicationDto>) {
    setError(null);
    const result = await saveApplication(jobId, {
      status: patch.status,
      appliedAt: patch.appliedAt,
      interviewAt: patch.interviewAt,
      followUpAt: patch.followUpAt,
      notes: patch.notes,
    });
    if (!result.ok || !result.data) {
      setError(result.error ?? "Could not update application.");
      return;
    }
    setApps((current) => ({ ...current, [jobId]: result.data! }));
  }

  const visible = jobs.filter((job) => {
    const app = apps[job.id];
    if (filter === "all") return true;
    if (filter === "followup") return isFollowUp(app);
    const status = app?.status ?? "SAVED";
    return status === filter;
  });

  const summary = jobs.reduce<Record<string, number>>((acc, job) => {
    const status = apps[job.id]?.status ?? "SAVED";
    acc[status] = (acc[status] ?? 0) + 1;
    return acc;
  }, {});
  const followUpCount = jobs.filter((job) => isFollowUp(apps[job.id])).length;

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

      <div className="summary-row">
        {STATUS_OPTIONS.map((status) => (
          <span key={status} className="summary-chip">
            {STATUS_LABEL[status]}: {summary[status] ?? 0}
          </span>
        ))}
        {followUpCount > 0 && (
          <span className="summary-chip followup">Follow up: {followUpCount}</span>
        )}
      </div>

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
        {followUpCount > 0 && (
          <button
            type="button"
            className={`filter-chip${filter === "followup" ? " active" : ""}`}
            onClick={() => setFilter("followup")}
          >
            Needs follow-up ({followUpCount})
          </button>
        )}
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
                    onChange={(event) => void handleUpdate(job.id, { status: event.target.value })}
                    aria-label={`Status for ${job.title}`}
                  >
                    {STATUS_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {STATUS_LABEL[option]}
                      </option>
                    ))}
                  </select>
                  <label className="date-field">
                    Interview
                    <input
                      type="date"
                      value={app?.interviewAt ? app.interviewAt.slice(0, 10) : ""}
                      onChange={(event) =>
                        void handleUpdate(job.id, {
                          interviewAt: event.target.value ? `${event.target.value}T00:00:00.000Z` : null,
                        })
                      }
                    />
                  </label>
                  <label className="date-field">
                    Follow up
                    <input
                      type="date"
                      value={app?.followUpAt ? app.followUpAt.slice(0, 10) : ""}
                      onChange={(event) =>
                        void handleUpdate(job.id, {
                          followUpAt: event.target.value ? `${event.target.value}T00:00:00.000Z` : null,
                        })
                      }
                    />
                  </label>
                </div>
                <textarea
                  className="app-notes"
                  placeholder="Notes (interviewer, next step, etc.)"
                  defaultValue={app?.notes ?? ""}
                  onBlur={(event) => void handleUpdate(job.id, { notes: event.target.value || null })}
                />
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

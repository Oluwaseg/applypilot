import { useEffect, useState } from "react";
import { MESSAGES, STORAGE_KEYS } from "@applypilot/constants";
import type {
  AutofillPlanDto,
  DetectFormResponseDto,
  FillFormPayloadDto,
  FillFormResponseDto,
  JobDto,
  MatchRunDto,
} from "@applypilot/shared-types";
import {
  fetchDocumentFile,
  getJob,
  getJobMatch,
  matchJob,
  planAutofill,
  selectResume,
} from "../../lib/api";

function send<T>(message: unknown): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

const SOURCE_LABEL: Record<AutofillPlanDto["fields"][number]["source"], string> = {
  rules: "profile",
  template: "saved answer",
  ai: "AI draft",
};

function shorten(value: string, max = 90): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function AutofillCard({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<JobDto | null>(null);
  const [run, setRun] = useState<MatchRunDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"scan" | "fill" | "choose" | null>(null);
  const [plan, setPlan] = useState<AutofillPlanDto | null>(null);
  const [fillResult, setFillResult] = useState<FillFormResponseDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void Promise.all([getJob(jobId), getJobMatch(jobId)]).then(([jobResult, matchResult]) => {
      if (!alive) return;
      if (jobResult.ok && jobResult.data) setJob(jobResult.data);
      if (matchResult.ok && matchResult.data) setRun(matchResult.data.run);
      setLoading(false);
    });

    // MatchPanel may record a selection after this card mounted.
    const onMatchUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ jobId?: string }>).detail;
      if (detail?.jobId !== jobId) return;
      void getJobMatch(jobId).then((result) => {
        if (alive && result.ok && result.data) setRun(result.data.run);
      });
    };
    window.addEventListener("applypilot:match-updated", onMatchUpdated);

    return () => {
      alive = false;
      window.removeEventListener("applypilot:match-updated", onMatchUpdated);
    };
  }, [jobId]);

  const selected = run?.selectedDocumentId
    ? run.results.find((result) => result.documentId === run.selectedDocumentId) ?? null
    : null;

  async function choose(documentId: string) {
    setBusy("choose");
    setError(null);
    const response = await selectResume(jobId, documentId);
    setBusy(null);
    if (!response.ok || !response.data) {
      setError(response.error ?? "Could not record this resume");
      return;
    }
    setRun(response.data);
    setPlan(null);
    setFillResult(null);
    setError(null);
  }

  async function rank() {
    setBusy("choose");
    setError(null);
    const response = await matchJob(jobId);
    setBusy(null);
    if (!response.ok || !response.data) {
      setError(response.error ?? "Could not rank the resumes");
      return;
    }
    setRun(response.data);
  }

  async function scan() {
    if (!selected) {
      setError("Choose a resume for this job first.");
      return;
    }
    setBusy("scan");
    setError(null);
    setNotice(null);
    setFillResult(null);

    const detected = await send<DetectFormResponseDto>({ type: MESSAGES.formDetect });
    if (!detected.ok) {
      setBusy(null);
      setPlan(null);
      setError(detected.error ?? "Could not read a form on this page.");
      return;
    }

    const fields = detected.fields ?? [];
    if (fields.length === 0) {
      setBusy(null);
      setPlan(null);
      setError("No application fields were found on this page. Open the employer's form first.");
      return;
    }

    const response = await planAutofill({
      jobId,
      documentId: selected.documentId,
      fields,
      page: {
        iframeCount: detected.iframeCount ?? 0,
        unsupportedShadowRoots: detected.unsupportedShadowRoots ?? 0,
      },
    });
    setBusy(null);
    if (!response.ok || !response.data) {
      setPlan(null);
      setError(response.error ?? "Could not plan this form");
      return;
    }

    setPlan(response.data);
    setNotice(
      `${fields.length} field${fields.length === 1 ? "" : "s"} found on this page. Review before filling.`,
    );
  }

  async function fill() {
    if (!plan) return;
    setBusy("fill");
    setError(null);

    const mappings = plan.fields
      .filter((field) => field.value !== null && field.type !== "file")
      .map((field) => ({
        fieldId: field.fieldId,
        value: field.value ?? "",
        type: field.type,
        tag: field.type === "file" ? "input" : field.type === "select-one" || field.type === "select-multiple" ? "select" : field.type === "textarea" ? "textarea" : field.type === "contenteditable" ? "contenteditable" : "input",
        label: field.label,
        source: field.source,
      }));

    let filePayload: FillFormPayloadDto["file"] = null;
    if (plan.file) {
      const downloaded = await fetchDocumentFile(plan.file.downloadPath);
      if (!downloaded.ok || !downloaded.base64) {
        setBusy(null);
        setError(
          downloaded.error ??
            "The chosen resume could not be downloaded. The form was not filled.",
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
        setBusy(null);
        setError("The page has no file input for the resume. Fill it manually.");
        return;
      }
    }

    // Open the inline review modal in the page.
    const reviewResponse = await send<FillFormResponseDto>({
      type: MESSAGES.formReview,
      payload: { mappings, file: filePayload } satisfies FillFormPayloadDto,
    });
    if (!reviewResponse.ok) {
      setBusy(null);
      setError(reviewResponse.error ?? "Could not open the review modal");
      return;
    }
    if (!reviewResponse.modalShown) {
      setBusy(null);
      setError("The review modal did not open on this page");
      return;
    }

    // Wait for the user to confirm or close the review modal. There is no
    // fixed 60s cutoff: reviewing and editing answers can take a while.
    let pollAttempts = 0;
    const maxPolls = 1800; // ~6 minutes at 200ms, a safety net only
    let result: { ok: boolean; outcome?: FillFormResponseDto; error?: string } | null = null;
    while (pollAttempts < maxPolls) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      pollAttempts += 1;
      result = await send<{ ok: boolean; outcome?: FillFormResponseDto; error?: string }>({
        type: MESSAGES.getReviewResult,
      });
      if (result && (result.ok || (result.error && result.error !== "no result yet"))) break;
      // result.ok === false means "no result yet" — keep polling.
    }
    setBusy(null);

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
    setFillResult(outcome);
    setNotice(
      outcome.failed > 0 || outcome.fileOk === false
        ? `${outcome.failed} field${outcome.failed === 1 ? "" : "s"} could not be filled.${outcome.fileOk === false ? " Resume upload failed — do not submit." : ""}`
        : `Filled ${outcome.filled} field${outcome.filled === 1 ? "" : "s"}. Review the page before doing anything else.`,
    );
  }

  function reset() {
    setPlan(null);
    setFillResult(null);
    setError(null);
    setNotice(null);
    setShowAll(false);
  }

  const unresolved = plan?.unresolved ?? [];
  const requiredGaps = unresolved.filter((field) => field.required);
  const fileFailed = fillResult?.fileOk === false;
  const missingResume = Boolean(plan?.file) && fillResult !== null && fillResult.fileOk === null;
  const blocked = requiredGaps.length > 0 || fileFailed;
  const needsFile = plan !== null && unresolved.some((field) => field.type === "file");

  const visibleFields = plan
    ? showAll
      ? plan.fields
      : plan.fields.slice(0, 12)
    : [];

  return (
    <section className="card autofill">
      <div className="match-title">
        <h2>Autofill application</h2>
        {job && (
          <span className="muted small">
            {job.title} · {job.company}
          </span>
        )}
      </div>

      {loading && <p className="muted small">Loading the last captured job…</p>}

      {!loading && !job && (
        <p className="muted small">
          The last captured job could not be loaded. Capture the job again to autofill.
        </p>
      )}

      {!loading && job && (
        <>
          {run && run.results.length > 0 && (
            <label className="resume-choice">
              Resume for this application
              <select
                value={run.selectedDocumentId ?? ""}
                onChange={(event) => void choose(event.target.value)}
                disabled={busy !== null}
              >
                <option value="" disabled>
                  Choose a resume
                </option>
                {run.results.map((result) => (
                  <option key={result.documentId} value={result.documentId}>
                    {result.baseName} · {result.score.toFixed(1)} ({result.band.toLowerCase()})
                  </option>
                ))}
              </select>
            </label>
          )}

          {!run && (
            <button type="button" className="ghost" onClick={() => void rank()} disabled={busy !== null}>
              {busy === "choose" ? "Ranking…" : "Rank this client's resumes first"}
            </button>
          )}

          {run && run.results.length === 0 && (
            <p className="muted small">No parsed resumes yet. Scan the client folder in Settings.</p>
          )}

          {run && run.results.length > 0 && !selected && (
            <p className="muted small">Choose a resume above to enable filling.</p>
          )}

          {selected && (
            <>
              <p className="muted small">
                Using <strong>{selected.baseName}</strong>. The file is uploaded from the
                client folder when the form has a resume input.
              </p>

              {!plan && (
                <button type="button" onClick={() => void scan()} disabled={busy !== null}>
                  {busy === "scan" ? "Reading the form…" : "Scan this application form"}
                </button>
              )}

              {plan && (
                <>
                  <dl className="autofill-counts">
                    <div>
                      <dt>Filled</dt>
                      <dd>{plan.counts.filled}</dd>
                    </div>
                    <div>
                      <dt>Needs review</dt>
                      <dd>{plan.counts.needsReview}</dd>
                    </div>
                    <div>
                      <dt>Needs you</dt>
                      <dd>{plan.counts.unresolved}</dd>
                    </div>
                    <div className={requiredGaps.length > 0 ? "bad" : ""}>
                      <dt>Required gaps</dt>
                      <dd>{plan.counts.requiredUnresolved}</dd>
                    </div>
                  </dl>

                  {blocked && (
                    <div className="gate">
                      <strong>Submission is blocked.</strong>
                      <p className="small">
                        Fill every required field below on the page before submitting.
                        Nothing on this form has been submitted.
                      </p>
                      <ul className="small">
                        {requiredGaps.slice(0, 8).map((field) => (
                          <li key={field.fieldId}>{field.label}</li>
                        ))}
                        {fileFailed && <li>Resume upload failed</li>}
                      </ul>
                    </div>
                  )}

                  {!blocked && needsFile && !plan.file && (
                    <div className="gate">
                      <strong>Resume upload is unavailable.</strong>
                      <p className="small">
                        This resume has no file to upload. Submission is blocked until you
                        attach one manually.
                      </p>
                    </div>
                  )}

                  {plan.fields.length > 0 && (
                    <ul className="autofill-list">
                      {visibleFields.map((field) => (
                        <li key={field.fieldId} className={field.requiresReview ? "review" : ""}>
                          <div className="autofill-line">
                            <span className="autofill-label">{field.label}</span>
                            <span className={`source-tag ${field.source}`}>
                              {SOURCE_LABEL[field.source]}
                              {field.confidence !== undefined &&
                                ` · ${Math.round(field.confidence * 100)}%`}
                            </span>
                          </div>
                          <span className="autofill-value">
                            {field.type === "file" ? "resume file" : shorten(field.value ?? "")}
                          </span>
                          {field.requiresReview && (
                            <span className="muted small">Check this draft before submitting.</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {plan.fields.length > 12 && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => setShowAll((current) => !current)}
                    >
                      {showAll ? "Show fewer" : `Show all ${plan.fields.length} filled fields`}
                    </button>
                  )}

                  {unresolved.length > 0 && (
                    <div className="needs-you">
                      <strong>Needs you ({unresolved.length})</strong>
                      <ul>
                        {unresolved.slice(0, 12).map((field) => (
                          <li key={field.fieldId}>
                            {field.label}
                            {field.required && <span className="tag required">required</span>}
                          </li>
                        ))}
                      </ul>
                      {unresolved.length > 12 && (
                        <p className="muted small">…and {unresolved.length - 12} more.</p>
                      )}
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() => {
                          const text = unresolved.map((field) => `${field.required ? "[required] " : ""}${field.label}`).join("\n");
                          void navigator.clipboard?.writeText(text);
                        }}
                      >
                        Copy checklist
                      </button>
                    </div>
                  )}

                  {plan.warnings.length > 0 && (
                    <ul className="warnings">
                      {plan.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  )}

                  <div className="row-buttons">
                    <button type="button" onClick={() => void fill()} disabled={busy !== null || plan.fields.length === 0}>
                      {busy === "fill" ? "Waiting for review…" : "Review & fill"}
                    </button>
                    <button type="button" className="ghost" onClick={() => void scan()} disabled={busy !== null}>
                      {busy === "scan" ? "Reading…" : "Rescan"}
                    </button>
                    <button type="button" className="ghost" onClick={reset} disabled={busy !== null}>
                      Clear
                    </button>
                  </div>

                  {fillResult && (
                    <div className={`fill-summary ${fillResult.failed > 0 || fillResult.fileOk === false ? "bad" : "ok"}`}>
                      <p>
                        {fillResult.failed > 0
                          ? `${fillResult.failed} field${fillResult.failed === 1 ? "" : "s"} could not be filled.`
                          : "All planned fields were filled."}
                        {fillResult.fileOk === false && " Resume upload failed — do not submit."}
                        {missingResume && " The resume input was not confirmed."}
                      </p>
                      {fillResult.failed > 0 && (
                        <ul className="small">
                          {fillResult.results
                            .filter((result) => !result.ok)
                            .slice(0, 8)
                            .map((result) => {
                              const field = plan?.fields.find((candidate) => candidate.fieldId === result.fieldId);
                              return (
                                <li key={result.fieldId}>
                                  {field?.label ?? result.fieldId}
                                  {result.error ? ` — ${result.error}` : ""}
                                </li>
                              );
                            })}
                        </ul>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}

      {error && <p className="error">{error}</p>}
      {notice && !error && <p className="muted small">{notice}</p>}
    </section>
  );
}

/** Keeps the last captured job so the flow survives navigation/reopening. */
export default function AutofillPanel() {
  const [jobId, setJobId] = useState<string | null>(null);

  useEffect(() => {
    void chrome.storage.local
      .get(STORAGE_KEYS.lastJobId)
      .then((stored) => {
        const value = stored[STORAGE_KEYS.lastJobId];
        if (typeof value === "string" && value.length > 0) setJobId(value);
      });

    const listener = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== "local" || !(STORAGE_KEYS.lastJobId in changes)) return;
      const value = changes[STORAGE_KEYS.lastJobId]?.newValue;
      setJobId(typeof value === "string" && value.length > 0 ? value : null);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  if (!jobId) return null;
  return <AutofillCard key={jobId} jobId={jobId} />;
}

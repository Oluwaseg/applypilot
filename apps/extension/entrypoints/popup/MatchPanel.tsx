import { useState } from "react";
import type { MatchBand, MatchRunDto, ResumeMatchDto } from "@applypilot/shared-types";
import { matchJob, selectResume } from "../../lib/api";

const BAND_LABEL: Record<MatchBand, string> = {
  STRONG: "Strong",
  POSSIBLE: "Possible",
  WEAK: "Weak",
};

function Pill({ kind, children }: { kind: "matched" | "missing" | "unknown"; children: string }) {
  return <span className={`pill ${kind}`}>{children}</span>;
}

function MatchRow({
  result,
  best,
  selected,
  busy,
  onSelect,
}: {
  result: ResumeMatchDto;
  best: boolean;
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
}) {
  const band = result.band.toLowerCase();
  const hasDetails =
    result.matched.length > 0 ||
    result.missing.length > 0 ||
    result.unknown.length > 0 ||
    result.rationale.length > 0;
  return (
    <li className={`match-row${selected ? " selected" : ""}`}>
      <div className="match-row-top">
        <span className="doc-tile" aria-hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
            <path d="M14 2v6h6M8 13h8M8 17h5" />
          </svg>
        </span>
        <div className="match-name-text">
          <strong>{result.baseName}</strong>
          {(best || selected) && (
            <div className="match-tags">
              {best && <span className="tag tag-green">Suggested</span>}
              {selected && <span className="tag tag-blue">Selected</span>}
            </div>
          )}
        </div>
      </div>

      <div className="match-score-row">
        <span className="score">{result.score.toFixed(1)}</span>
        <span className={`band ${band}`}>{BAND_LABEL[result.band]}</span>
        <div className="meter" aria-hidden>
          <span className={band} style={{ width: `${Math.max(3, Math.min(100, result.score))}%` }} />
        </div>
      </div>

      {hasDetails && (
        <details className="match-more">
          <summary>Why this score</summary>
          {result.matched.length > 0 && (
            <div className="chips">
              {result.matched.map((item) => (
                <Pill key={`m-${item.label}`} kind="matched">
                  {item.label}
                </Pill>
              ))}
            </div>
          )}
          {result.missing.length > 0 && (
            <div className="chips">
              {result.missing.map((item) => (
                <Pill key={`x-${item.label}`} kind="missing">
                  {item.label}
                </Pill>
              ))}
            </div>
          )}
          {result.unknown.length > 0 && (
            <div className="chips">
              {result.unknown.map((item) => (
                <Pill key={`u-${item.label}`} kind="unknown">
                  {`${item.label}?`}
                </Pill>
              ))}
            </div>
          )}
          {result.rationale.length > 0 && (
            <ul className="reasons">
              {result.rationale.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <p className="match-parts">
            Must-have {Math.round(result.components.mustCoverage * 100)}% · Nice-to-have{" "}
            {Math.round(result.components.niceCoverage * 100)}% · Role{" "}
            {Math.round(result.components.roleAlignment * 100)}% · Experience{" "}
            {Math.round(result.components.yearsFit * 100)}%
          </p>
        </details>
      )}

      <button
        type="button"
        className={`btn btn-sm btn-block ${selected ? "btn-subtle" : "btn-secondary"}`}
        onClick={onSelect}
        disabled={busy || selected}
      >
        {selected ? (
          <>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 6 9 17l-5-5" />
            </svg>
            Using this resume
          </>
        ) : busy ? (
          "Saving…"
        ) : (
          "Use this resume"
        )}
      </button>
    </li>
  );
}

export default function MatchPanel({ jobId }: { jobId: string }) {
  const [run, setRun] = useState<MatchRunDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function runMatch() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const response = await matchJob(jobId);
    setBusy(false);
    if (!response.ok || !response.data) {
      setError(response.error ?? "Could not rank the resumes");
      return;
    }
    setRun(response.data);
    setNotice(
      response.data.results.length === 0
        ? null
        : response.data.results[0]!.score < 60
          ? "No strong match. Review the gaps before applying."
          : null,
    );
  }

  async function choose(documentId: string) {
    setChoosing(documentId);
    setError(null);
    const response = await selectResume(jobId, documentId);
    setChoosing(null);
    if (!response.ok || !response.data) {
      setError(response.error ?? "Could not record this choice");
      return;
    }
    setRun(response.data);
    setNotice(
      response.data.selectionSource === "manual"
        ? "Manual choice recorded. It will be used at fill time."
        : "Suggested resume recorded.",
    );
    window.dispatchEvent(
      new CustomEvent("applypilot:match-updated", { detail: { jobId } }),
    );
  }

  const best = run?.results[0];
  const noStrong = best !== undefined && best.score < 60;

  return (
    <div className="match">
      <div className="match-head">
        <div>
          <h3>Resume match</h3>
          <p className="match-sub">
            {run
              ? run.requirementsSource === "ai"
                ? "Scored from AI requirements"
                : "Scored from rules requirements"
              : "Rank this client's resumes against the posting."}
          </p>
        </div>
        {run && (
          <button
            type="button"
            className="link-btn"
            onClick={() => void runMatch()}
            disabled={busy || choosing !== null}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" />
            </svg>
            {busy ? "Matching…" : "Match again"}
          </button>
        )}
      </div>

      {!run && (
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => void runMatch()}
          disabled={busy || choosing !== null}
        >
          {busy ? "Matching resumes…" : "Find best resume"}
        </button>
      )}

      {run && run.results.length === 0 && (
        <p className="muted small">No parsed resumes yet. Add and scan the client&apos;s folder in Settings.</p>
      )}

      {noStrong && (
        <div className="callout callout-warn compact">
          <strong>No strong match — best is {best.score.toFixed(1)}.</strong>
          <p>You can still choose a resume and continue.</p>
        </div>
      )}

      {run && run.results.length > 0 && (
        <ol className="match-list">
          {run.results.map((result) => (
            <MatchRow
              key={result.documentId}
              result={result}
              best={result.documentId === run.bestDocumentId}
              selected={result.documentId === run.selectedDocumentId}
              busy={choosing !== null}
              onSelect={() => void choose(result.documentId)}
            />
          ))}
        </ol>
      )}

      {error && <p className="error-note">{error}</p>}
      {notice && !error && <p className="muted small note-line">{notice}</p>}
    </div>
  );
}

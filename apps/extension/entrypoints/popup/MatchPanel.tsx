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
  return (
    <li className={`match-row ${selected ? "selected" : ""}`}>
      <div className="match-head">
        <div className="match-name">
          <strong>{result.baseName}</strong>
          {best && <span className="tag suggested">Suggested</span>}
          {selected && <span className="tag chosen">Selected</span>}
        </div>
        <div className="match-score">
          <span className={`band ${result.band.toLowerCase()}`}>{BAND_LABEL[result.band]}</span>
          <span className="score">{result.score.toFixed(1)}</span>
        </div>
      </div>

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

      <ul className="reasons">
        {result.rationale.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <p className="muted small match-components">
        Score parts: must-have {Math.round(result.components.mustCoverage * 100)}%,
        nice-to-have {Math.round(result.components.niceCoverage * 100)}%,
        role {Math.round(result.components.roleAlignment * 100)}%,
        experience {Math.round(result.components.yearsFit * 100)}%
      </p>

      <button
        type="button"
        className={selected ? "ghost" : ""}
        onClick={onSelect}
        disabled={busy || selected}
      >
        {selected ? "Chosen" : busy ? "Saving…" : "Use this resume"}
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
      <div className="match-title">
        <strong>Resume match</strong>
        {run && (
          <span className="muted small">
            {run.requirementsSource === "ai" ? "AI requirements" : "Rules requirements"}
          </span>
        )}
      </div>

      {!run && (
        <p className="muted small">
          Rank this client&apos;s resumes against the posting. The score is arithmetic
          over parsed resumes, not a guess.
        </p>
      )}

      {run && run.results.length === 0 && (
        <p className="muted small">
          No parsed resumes yet. Add and scan the client&apos;s folder in Settings.
        </p>
      )}

      {noStrong && (
        <p className="no-strong">
          No strong match — best is {best.score.toFixed(1)}. You can still choose a
          resume and continue.
        </p>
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

      {error && <p className="error">{error}</p>}
      {notice && !error && <p className="muted small">{notice}</p>}

      <div className="row-buttons">
        <button type="button" className={run ? "ghost" : ""} onClick={() => void runMatch()} disabled={busy || choosing !== null}>
          {busy ? "Matching…" : run ? "Match again" : "Find best resume"}
        </button>
      </div>
    </div>
  );
}

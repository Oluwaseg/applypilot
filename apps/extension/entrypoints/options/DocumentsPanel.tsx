import { useCallback, useEffect, useState } from "react";
import { MESSAGES } from "@applypilot/constants";
import type { DocumentDto, ScanResultDto, WorkspaceDto } from "@applypilot/shared-types";
import type { RequestResult } from "../../lib/api";

function send<T>(message: unknown): Promise<RequestResult<T>> {
  return chrome.runtime.sendMessage(message) as Promise<RequestResult<T>>;
}

const STATUS_LABEL: Record<DocumentDto["parseStatus"], string> = {
  PARSED: "Parsed",
  DRIFTED: "Drifted",
  FAILED: "Failed",
  PENDING: "Pending",
};

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function summary(result: ScanResultDto): string {
  const parts = [
    `${plural(result.scannedFiles, "file")} → ${plural(result.documents, "resume")}`,
    `${result.created} new`,
    `${result.updated} updated`,
    `${result.unchanged} unchanged`,
  ];
  if (result.ignored > 0) parts.push(`${result.ignored} ignored`);
  if (result.failed > 0) parts.push(`${result.failed} failed`);
  if (result.drifted > 0) parts.push(`${result.drifted} drifted`);
  return parts.join(" · ");
}

function fileName(path: string | null): string {
  if (!path) return "";
  return path.split("/").pop() ?? path;
}

interface DocumentsPanelProps {
  workspace: WorkspaceDto;
  onWorkspace: (workspace: WorkspaceDto) => void;
}

export default function DocumentsPanel({ workspace, onWorkspace }: DocumentsPanelProps) {
  const [folder, setFolder] = useState(workspace.rootPath ?? "");
  const [docs, setDocs] = useState<DocumentDto[]>([]);
  const [busy, setBusy] = useState<string | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy((current) => current ?? "load");
    const result = await send<{ items: DocumentDto[] }>({ type: MESSAGES.documentsList });
    setBusy(null);
    if (!result.ok || !result.data) {
      if (result.status !== 401) setError(result.error ?? "Could not list documents");
      return;
    }
    setDocs(result.data.items);
  }, []);

  useEffect(() => {
    if (workspace.rootPath) void load();
    else setBusy(null);
  }, [load, workspace.rootPath]);

  async function handleSaveAndScan() {
    setError(null);
    setNotice(null);
    setBusy("folder");

    const saved = await send<WorkspaceDto>({
      type: MESSAGES.folderSet,
      rootPath: folder.trim(),
    });
    if (!saved.ok || !saved.data) {
      setBusy(null);
      setError(saved.error ?? "Could not use that folder");
      return;
    }

    onWorkspace(saved.data);
    await runScan(saved.data.rootPath ?? folder.trim());
  }

  async function runScan(rootPath = workspace.rootPath) {
    if (!rootPath) {
      setError("Choose a resume folder first");
      return;
    }
    setBusy("scan");
    setError(null);
    setNotice(null);

    const result = await send<ScanResultDto>({ type: MESSAGES.documentsScan });
    setBusy(null);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Scan failed");
      return;
    }
    setDocs(result.data.items);
    setNotice(summary(result.data));
  }

  async function refreshDocuments() {
    await load();
  }

  return (
    <section className="card">
      <div className="row between">
        <h2>Resume folder</h2>
        <span className="muted small">{docs.length > 0 ? plural(docs.length, "resume") : ""}</span>
      </div>

      <p className="muted">
        Absolute path to this client&apos;s resume folder. Only PDF and DOCX files in this
        folder are read; subfolders are not scanned.
      </p>

      <div className="inline">
        <label htmlFor="folder">Folder</label>
        <input
          id="folder"
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
          placeholder="/home/you/Documents/Client Name"
          spellCheck={false}
        />
        <button
          type="button"
          onClick={() => void handleSaveAndScan()}
          disabled={busy !== null || folder.trim().length === 0}
        >
          {busy === "folder" ? "Saving…" : "Save & scan"}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => void runScan()}
          disabled={busy !== null || !workspace.rootPath}
        >
          {busy === "scan" ? "Scanning…" : "Scan"}
        </button>
      </div>

      {workspace.rootPath && (
        <p className="muted small path">{workspace.rootPath}</p>
      )}
      {notice && <p className="ok small">{notice}</p>}
      {error && <p className="error">{error}</p>}

      <div className="docs">
        {docs.length === 0 && workspace.rootPath && busy === null && (
          <p className="muted">No resumes cached yet. Run a scan.</p>
        )}
        {docs.map((document) => (
          <DocumentCard
            key={document.id}
            document={document}
            all={docs}
            onUpdated={(updated) =>
              setDocs((current) =>
                current.map((entry) => (entry.id === updated.id ? updated : entry)),
              )
            }
            onRefresh={() => void refreshDocuments()}
          />
        ))}
      </div>
    </section>
  );
}

interface DocumentCardProps {
  document: DocumentDto;
  all: DocumentDto[];
  onUpdated: (document: DocumentDto) => void;
  onRefresh: () => void;
}

function DocumentCard({ document, all, onUpdated, onRefresh }: DocumentCardProps) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState("");
  const [fields, setFields] = useState(() => initialFields(document));

  useEffect(() => {
    setFields(initialFields(document));
  }, [document]);

  const profile = document.profile;
  const others = all.filter((entry) => entry.id !== document.id);

  async function handleSaveFields(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError(null);

    const override = {
      identity: {
        fullName: fields.fullName,
        email: fields.email,
        phone: fields.phone || null,
        location: fields.location || null,
      },
      targeting: { headline: fields.headline || null },
      summary: fields.summary,
    };

    const result = await send<DocumentDto>({
      type: MESSAGES.documentOverride,
      id: document.id,
      override,
    });
    setBusy(null);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Could not save corrections");
      return;
    }
    onUpdated(result.data);
    setEditing(false);
  }

  async function handleSplit(format: "PDF" | "DOCX") {
    setBusy(`split-${format}`);
    setError(null);
    const result = await send<DocumentDto>({
      type: MESSAGES.documentSplit,
      id: document.id,
      format,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.error ?? "Could not split this document");
      return;
    }
    onRefresh();
  }

  async function handleMerge() {
    if (!mergeTarget) return;
    setBusy("merge");
    setError(null);
    const result = await send<DocumentDto>({
      type: MESSAGES.documentsMerge,
      keepId: document.id,
      otherId: mergeTarget,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.error ?? "Could not merge these documents");
      return;
    }
    setMergeTarget("");
    onRefresh();
  }

  return (
    <article className={`doc ${document.parseStatus.toLowerCase()}`}>
      <header className="doc-head">
        <div>
          <h3>{document.baseName}</h3>
          <div className="chips">
            {document.versions.map((version) => (
              <span key={version.id} className="chip" title={version.path}>
                {version.format}
              </span>
            ))}
            <span className={`badge ${document.parseStatus.toLowerCase()}`}>
              {STATUS_LABEL[document.parseStatus]}
            </span>
          </div>
        </div>
        <div className="doc-actions">
          <button type="button" className="ghost small-btn" onClick={() => setEditing((v) => !v)}>
            {editing ? "Close" : "Fix fields"}
          </button>
        </div>
      </header>

      {profile ? (
        <dl className="doc-facts">
          <div>
            <dt>Name</dt>
            <dd>{profile.identity.fullName || "—"}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{profile.identity.email || "—"}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>{profile.identity.location ?? "—"}</dd>
          </div>
          <div>
            <dt>Headline</dt>
            <dd>{profile.targeting.headline ?? "—"}</dd>
          </div>
          <div>
            <dt>Experience</dt>
            <dd>
              {profile.experience.length} roles · {profile.derived.totalYears} yrs
            </dd>
          </div>
          <div>
            <dt>Skills</dt>
            <dd>{profile.skills.length} groups</dd>
          </div>
        </dl>
      ) : (
        <p className="muted small">No parsed profile for this document.</p>
      )}

      {document.parseStatus === "FAILED" && (
        <p className="error">
          {document.parseError ?? "This file could not be read. Other resumes are unaffected."}
        </p>
      )}
      {document.parseStatus === "DRIFTED" && (
        <p className="warn">
          The DOCX and PDF texts differ. The profile uses the most recently edited file;
          regenerate the other so they match.
        </p>
      )}
      {document.needsReview && document.parseStatus !== "DRIFTED" && (
        <p className="warn">
          These two files were paired heuristically
          {document.pairConfidence !== null
            ? ` (${Math.round(document.pairConfidence * 100)}% stem similarity)`
            : ""}
          . If they are not the same resume, split them.
        </p>
      )}

      {editing && (
        <form className="fix" onSubmit={handleSaveFields}>
          <div className="fix-grid">
            <label>
              Full name
              <input
                value={fields.fullName}
                onChange={(event) => setFields({ ...fields, fullName: event.target.value })}
              />
            </label>
            <label>
              Email
              <input
                value={fields.email}
                onChange={(event) => setFields({ ...fields, email: event.target.value })}
              />
            </label>
            <label>
              Phone
              <input
                value={fields.phone}
                onChange={(event) => setFields({ ...fields, phone: event.target.value })}
              />
            </label>
            <label>
              Location
              <input
                value={fields.location}
                onChange={(event) => setFields({ ...fields, location: event.target.value })}
              />
            </label>
            <label className="wide">
              Headline
              <input
                value={fields.headline}
                onChange={(event) => setFields({ ...fields, headline: event.target.value })}
              />
            </label>
            <label className="wide">
              Summary
              <textarea
                rows={3}
                value={fields.summary}
                onChange={(event) => setFields({ ...fields, summary: event.target.value })}
              />
            </label>
          </div>
          <div className="row">
            <button type="submit" disabled={busy !== null}>
              {busy === "save" ? "Saving…" : "Save corrections"}
            </button>
            <span className="muted small">
              Stored separately; rescanning the file will not undo these edits.
            </span>
          </div>
        </form>
      )}

      <details className="pairing">
        <summary>Pairing tools</summary>
        <div className="pairing-body">
          {document.versions.length === 2 && (
            <div className="row wrap">
              <span className="muted small">Wrongly paired? Split out</span>
              {document.versions.map((version) => (
                <button
                  key={version.id}
                  type="button"
                  className="ghost small-btn"
                  disabled={busy !== null}
                  onClick={() => void handleSplit(version.format)}
                >
                  {busy === `split-${version.format}` ? "Splitting…" : version.format}
                </button>
              ))}
            </div>
          )}

          {others.length > 0 && (
            <div className="row wrap">
              <span className="muted small">Merge this with</span>
              <select value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)}>
                <option value="">Choose a document…</option>
                {others.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.baseName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ghost small-btn"
                disabled={busy !== null || !mergeTarget}
                onClick={() => void handleMerge()}
              >
                {busy === "merge" ? "Merging…" : "Merge"}
              </button>
            </div>
          )}

          <p className="muted small">
            Files on disk are never moved. Splitting only changes how ApplyPilot groups this
            resume; a later scan may re-pair it.
          </p>
        </div>
      </details>

      {error && <p className="error">{error}</p>}
    </article>
  );
}

function initialFields(document: DocumentDto) {
  const profile = document.profile;
  return {
    fullName: profile?.identity.fullName ?? "",
    email: profile?.identity.email ?? "",
    phone: profile?.identity.phone ?? "",
    location: profile?.identity.location ?? "",
    headline: profile?.targeting.headline ?? "",
    summary: profile?.summary ?? "",
  };
}

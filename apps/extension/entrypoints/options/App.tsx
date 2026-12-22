import { useEffect, useState } from "react";
import { APP_NAME, MESSAGES, STORAGE_KEYS } from "@applypilot/constants";
import type { StatusResponse, WorkspaceDto } from "@applypilot/shared-types";
import { getApiOrigin, getToken, setApiOrigin, updateWorkspaceSettings } from "../../lib/api";
import { APP_LOGO_DATA_URI } from "../../lib/brand";
import AnswersPanel from "./AnswersPanel";
import ApplicationsPanel from "./ApplicationsPanel";
import DocumentsPanel from "./DocumentsPanel";

function send<T>(message: unknown): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

const STATUS_LABEL: Record<StatusResponse["status"], string> = {
  connected: "Connected",
  offline: "Service offline",
  unauthorized: "Token not recognised",
  unconfigured: "Not set up",
};

type SectionId = "general" | "applications" | "answers" | "resumes";

function Icon({ name }: { name: "general" | "applications" | "answers" | "resumes" | "refresh" | "check" | "alert" }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (name) {
    case "general":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M3 9h18M9 20V9" />
        </svg>
      );
    case "applications":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 9h10M7 13h10M7 17h6" />
        </svg>
      );
    case "answers":
      return (
        <svg {...common}>
          <path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12" />
          <circle cx="16" cy="6" r="2" />
          <circle cx="8" cy="12" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
      );
    case "resumes":
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16h.01" />
        </svg>
      );
  }
}

export default function App() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [origin, setOrigin] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<SectionId>("general");
  const [checked, setChecked] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState({
    dailyLimit: 5,
    requireApproval: true,
    aiEnabled: true,
  });
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  async function refresh() {
    setError(null);
    const [currentOrigin, token, next] = await Promise.all([
      getApiOrigin(),
      getToken(),
      send<StatusResponse>({ type: MESSAGES.getStatus }).catch(() => null),
    ]);
    setOrigin(currentOrigin);
    setHasToken(Boolean(token));
    if (next) setStatus(next);
    setChecked(true);
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Jump to the linked section once the workspace is loaded.
  useEffect(() => {
    if (status?.status !== "connected") return;
    const hash = location.hash.replace("#", "") as SectionId;
    if (hash === "general" || hash === "applications" || hash === "answers" || hash === "resumes") {
      setActive(hash);
      window.requestAnimationFrame(() => {
        document.getElementById(hash)?.scrollIntoView({ block: "start" });
      });
    }
  }, [status?.status]);

  function goTo(id: SectionId) {
    setActive(id);
    history.replaceState(null, "", `#${id}`);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleWorkspace(workspace: WorkspaceDto) {
    setStatus((current) =>
      current
        ? { ...current, status: "connected", workspace, error: undefined }
        : { status: "connected", workspace, apiOrigin: origin },
    );
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmed = origin.trim();
    if (!/^https?:\/\/[^/]+$/.test(trimmed)) {
      setError("Use an origin only, for example http://127.0.0.1:7331");
      return;
    }
    await setApiOrigin(trimmed);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    await refresh();
  }

  const connected = status?.status === "connected" && Boolean(status.workspace);
  const workspace = connected ? status!.workspace! : null;
  const statusKey = status?.status ?? null;

  useEffect(() => {
    if (!workspace) return;
    setSettingsDraft({
      dailyLimit: workspace.settings?.dailyLimit ?? 5,
      requireApproval: workspace.settings?.requireApproval ?? true,
      aiEnabled: workspace.settings?.aiEnabled ?? true,
    });
  }, [workspace]);
  const initial = workspace?.name.trim().charAt(0).toUpperCase() || "W";

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="side-brand">
          <img src={APP_LOGO_DATA_URI} alt="" />
          <span>{APP_NAME}</span>
        </div>

        <nav className="nav" aria-label="Settings sections">
          <span className="nav-label">Workspace</span>
          <button
            type="button"
            className={`nav-item${active === "general" ? " active" : ""}`}
            onClick={() => goTo("general")}
          >
            <Icon name="general" />
            General
          </button>
          <button
            type="button"
            className={`nav-item${active === "applications" ? " active" : ""}`}
            onClick={() => goTo("applications")}
            disabled={!connected}
          >
            <Icon name="applications" />
            Applications
          </button>
          <button
            type="button"
            className={`nav-item${active === "answers" ? " active" : ""}`}
            onClick={() => goTo("answers")}
            disabled={!connected}
          >
            <Icon name="answers" />
            Autofill answers
          </button>
          <button
            type="button"
            className={`nav-item${active === "resumes" ? " active" : ""}`}
            onClick={() => goTo("resumes")}
            disabled={!connected}
          >
            <Icon name="resumes" />
            Resumes
          </button>
        </nav>

        <div className="side-foot">
          {workspace ? (
            <div className="side-ws">
              <span className="ws-avatar">{initial}</span>
              <div className="side-ws-text">
                <strong>{workspace.name}</strong>
                <span>
                  <span className={`dot ${statusKey === "connected" ? "ok" : "bad"}`} aria-hidden />
                  {statusKey ? STATUS_LABEL[statusKey] : "Checking…"}
                </span>
              </div>
            </div>
          ) : (
            <div className="side-ws">
              <span className="ws-avatar muted-avatar">?</span>
              <div className="side-ws-text">
                <strong>No workspace</strong>
                <span>{statusKey ? STATUS_LABEL[statusKey] : "Checking…"}</span>
              </div>
            </div>
          )}
          <button type="button" className="btn btn-secondary btn-sm side-refresh" onClick={() => void refresh()}>
            <Icon name="refresh" />
            Re-check service
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="page-head">
          <h1>Settings</h1>
          <p>
            Manage this Chrome profile&apos;s client workspace, autofill answers and resume folder.
            Each profile keeps its own workspace and shares nothing with other profiles.
          </p>
        </header>

        <div className="stack">
          <section className="card" id="general">
            <header className="card-head">
              <div>
                <h2>Workspace</h2>
                <p className="card-sub">The client this browser profile belongs to.</p>
              </div>
              <span className={`status-pill ${statusKey ?? "idle"}`}>
                <span className="pill-dot" aria-hidden />
                {statusKey ? STATUS_LABEL[statusKey] : "Checking…"}
              </span>
            </header>

            {workspace ? (
              <>
                <div className="ws-profile">
                  <span className="ws-logo">{initial}</span>
                  <div className="ws-profile-text">
                    <strong>{workspace.name}</strong>
                    <span>Client workspace</span>
                  </div>
                </div>
                <dl className="facts">
                  <div>
                    <dt>Created</dt>
                    <dd>{new Date(workspace.createdAt).toLocaleDateString()}</dd>
                  </div>
                  <div>
                    <dt>Daily limit</dt>
                    <dd>{workspace.settings?.dailyLimit ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Approval required</dt>
                    <dd>{workspace.settings?.requireApproval ? "Yes" : "No"}</dd>
                  </div>
                  <div>
                    <dt>AI enabled</dt>
                    <dd>{workspace.settings?.aiEnabled ? "Yes" : "No"}</dd>
                  </div>
                </dl>
                <form
                  className="settings-form"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    setSettingsSaving(true);
                    setSettingsSaved(false);
                    const result = await updateWorkspaceSettings(settingsDraft);
                    setSettingsSaving(false);
                    if (!result.ok || !result.data) {
                      setError(result.error ?? "Could not save settings.");
                      return;
                    }
                    handleWorkspace(result.data);
                    setSettingsSaved(true);
                    setTimeout(() => setSettingsSaved(false), 2000);
                  }}
                >
                  <h3 className="group-title">Workspace settings</h3>
                  <div className="form-grid">
                    <label className="field" htmlFor="daily-limit">
                      <span>Daily limit</span>
                      <input
                        id="daily-limit"
                        type="number"
                        min={0}
                        max={100}
                        value={settingsDraft.dailyLimit}
                        onChange={(event) =>
                          setSettingsDraft((current) => ({
                            ...current,
                            dailyLimit: Number(event.target.value),
                          }))
                        }
                      />
                    </label>
                    <label className="field checkbox-field" htmlFor="require-approval">
                      <input
                        id="require-approval"
                        type="checkbox"
                        checked={settingsDraft.requireApproval}
                        onChange={(event) =>
                          setSettingsDraft((current) => ({
                            ...current,
                            requireApproval: event.target.checked,
                          }))
                        }
                      />
                      <span>Require approval before submit</span>
                    </label>
                    <label className="field checkbox-field" htmlFor="ai-enabled">
                      <input
                        id="ai-enabled"
                        type="checkbox"
                        checked={settingsDraft.aiEnabled}
                        onChange={(event) =>
                          setSettingsDraft((current) => ({
                            ...current,
                            aiEnabled: event.target.checked,
                          }))
                        }
                      />
                      <span>AI enabled</span>
                    </label>
                  </div>
                  <div className="form-foot">
                    <span className={`form-note${settingsSaved ? " ok" : ""}`}>
                      {settingsSaved ? "Settings saved." : ""}
                    </span>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={settingsSaving}
                    >
                      {settingsSaving ? "Saving…" : "Save settings"}
                    </button>
                  </div>
                </form>
                <details className="advanced">
                  <summary>Advanced</summary>
                  <p className="mono small">Workspace ID: {workspace.id}</p>
                </details>
              </>
            ) : (
              <p className="muted empty-line">
                {status?.error ?? "Open the ApplyPilot popup to create or connect a workspace."}
              </p>
            )}
          </section>

          {connected && (
            <>
              <section className="card" id="profile">
                <header className="card-head">
                  <div>
                    <h2>Browser profile</h2>
                    <p className="card-sub">
                      This Chrome profile is paired with the workspace above. Unpair it to start over
                      with a new client in this profile.
                    </p>
                  </div>
                </header>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    await chrome.storage.local.remove([
                      STORAGE_KEYS.token,
                      STORAGE_KEYS.workspaceId,
                      STORAGE_KEYS.workspaceName,
                      STORAGE_KEYS.lastJobId,
                    ]);
                    await refresh();
                  }}
                >
                  Unpair this profile
                </button>
              </section>
              <ApplicationsPanel />
              <AnswersPanel />
              <DocumentsPanel workspace={workspace!} onWorkspace={handleWorkspace} />
            </>
          )}

          <section className="card" id="service">
            <header className="card-head">
              <div>
                <h2>Local service</h2>
                <p className="card-sub">
                  ApplyPilot talks to the service on this computer. It binds to 127.0.0.1 only and is
                  never reachable from another device.
                </p>
              </div>
            </header>
            <form className="service-form" onSubmit={handleSave}>
              <label className="field" htmlFor="origin">
                <span>API origin</span>
                <div className="inline-control">
                  <input
                    id="origin"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="http://127.0.0.1:7331"
                    spellCheck={false}
                  />
                  <button type="submit" className="btn btn-primary">
                    Save
                  </button>
                </div>
              </label>
              {saved && (
                <p className="ok-note">
                  <Icon name="check" />
                  Service address saved.
                </p>
              )}
              {error && (
                <p className="error-note">
                  <Icon name="alert" />
                  {error}
                </p>
              )}
            </form>
          </section>

          <section className="card" id="profile">
            <header className="card-head">
              <div>
                <h2>Browser profile</h2>
                <p className="card-sub">
                  Identity for this Chrome profile. Clearing extension data creates a new workspace
                  token; earlier workspace data stays on the service but is no longer reachable here.
                </p>
              </div>
            </header>
            <div className="profile-row">
              <span className={`profile-icon${hasToken ? " ok" : " warn"}`}>
                <Icon name={hasToken ? "check" : "alert"} />
              </span>
              <div>
                <strong>{hasToken ? "Workspace token is stored" : "No workspace token yet"}</strong>
                <p className="muted small">
                  {hasToken
                    ? "The token stays in this Chrome profile. The service keeps only its hash, and it is never shown."
                    : "Create a workspace from the ApplyPilot popup to generate a token."}
                </p>
              </div>
            </div>
          </section>

          {!checked && (
            <p className="muted small center-note">Checking the local service…</p>
          )}
        </div>
      </main>
    </div>
  );
}

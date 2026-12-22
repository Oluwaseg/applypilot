import { useEffect, useState } from "react";
import { MESSAGES } from "@applypilot/constants";
import type { StatusResponse, WorkspaceDto } from "@applypilot/shared-types";
import { getApiOrigin, getToken, setApiOrigin } from "../../lib/api";
import { APP_LOGO_DATA_URI } from "../../lib/brand";
import AnswersPanel from "./AnswersPanel";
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

export default function App() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [origin, setOrigin] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
  }

  useEffect(() => {
    void refresh();
  }, []);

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
    setTimeout(() => setSaved(false), 1500);
    await refresh();
  }

  return (
    <main className="page">
      <header className="page-head">
        <img className="page-logo" src={APP_LOGO_DATA_URI} alt="" />
        <div>
          <h1>ApplyPilot <span className="page-tag">Settings</span></h1>
          <p className="muted">
            Settings for <strong>this Chrome profile</strong>. Each profile is one client
            workspace and shares nothing with the others.
          </p>
        </div>
      </header>

      <section className="card">
        <div className="row between">
          <h2>Workspace</h2>
          <span className={`pill ${status?.status ?? "offline"}`}>
            {status ? STATUS_LABEL[status.status] : "Checking…"}
          </span>
        </div>

        {status?.status === "connected" && status.workspace ? (
          <dl className="facts">
            <div>
              <dt>Client</dt>
              <dd>{status.workspace.name}</dd>
            </div>
            <div>
              <dt>Workspace ID</dt>
              <dd className="mono">{status.workspace.id}</dd>
            </div>
            <div>
              <dt>Created</dt>
              <dd>{new Date(status.workspace.createdAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Daily limit</dt>
              <dd>{status.workspace.settings?.dailyLimit ?? "—"}</dd>
            </div>
            <div>
              <dt>Approval required</dt>
              <dd>{status.workspace.settings?.requireApproval ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>AI enabled</dt>
              <dd>{status.workspace.settings?.aiEnabled ? "Yes" : "No"}</dd>
            </div>
          </dl>
        ) : (
          <p className="muted">{status?.error ?? "Open the extension popup to set up."}</p>
        )}
      </section>

      <section className="card">
        <h2>Local service</h2>
        <form onSubmit={handleSave} className="inline">
          <label htmlFor="origin">API origin</label>
          <input
            id="origin"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="http://127.0.0.1:7331"
          />
          <button type="submit">Save</button>
          {saved && <span className="ok small">Saved</span>}
        </form>
        {error && <p className="error">{error}</p>}
        <p className="muted small">
          The service binds to 127.0.0.1 only. It is never reachable from another device.
        </p>
      </section>

      <section className="card">
        <h2>Identity</h2>
        <p className="muted">
          This profile's token is {hasToken ? "present" : "not created yet"}. The token is
          stored in this Chrome profile and only its hash is kept by the service. It is
          never displayed.
        </p>
        <p className="muted small">
          Clearing extension data in this profile creates a new workspace token; the
          previous workspace's data remains on the service but is no longer accessible
          from here.
        </p>
      </section>

      {status?.status === "connected" && status.workspace && (
        <>
          <AnswersPanel />
          <DocumentsPanel workspace={status.workspace} onWorkspace={handleWorkspace} />
        </>
      )}

      <footer>
        <button className="ghost" onClick={() => void refresh()}>
          Re-check service
        </button>
      </footer>
    </main>
  );
}

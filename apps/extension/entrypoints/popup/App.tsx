import { useEffect, useState } from "react";
import { MESSAGES } from "@applypilot/constants";
import type { StatusResponse } from "@applypilot/shared-types";
import { testPageAccess, type PageAccessResult } from "../../lib/api";
import JobCapture from "./JobCapture";
import AutofillPanel from "./AutofillPanel";

type Phase = "loading" | "ready";

function send<T>(message: unknown): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

function StatusDot({ status }: { status: StatusResponse["status"] | "loading" }) {
  const tone =
    status === "connected"
      ? "ok"
      : status === "offline"
        ? "bad"
        : status === "unauthorized"
          ? "warn"
          : "idle";
  return <span className={`dot ${tone}`} aria-hidden />;
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<PageAccessResult | null>(null);

  async function refresh() {
    setError(null);
    try {
      const next = await send<StatusResponse>({ type: MESSAGES.getStatus });
      setStatus(next);
    } catch (e) {
      setStatus({
        status: "offline",
        workspace: null,
        apiOrigin: "",
        error: e instanceof Error ? e.message : "Extension background unavailable",
      });
    } finally {
      setPhase("ready");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleRegister(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const next = await send<StatusResponse>({ type: MESSAGES.register, name });
      setStatus(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not register workspace");
    } finally {
      setBusy(false);
    }
  }

  async function handleTestPage() {
    setBusy(true);
    setPage(null);
    try {
      setPage(await testPageAccess());
    } finally {
      setBusy(false);
    }
  }

  if (phase === "loading") {
    return (
      <main className="popup">
        <Header status="loading" />
        <p className="muted">Checking local service…</p>
      </main>
    );
  }

  return (
    <main className="popup">
      <Header status={status?.status ?? "offline"} />

      {status?.status === "unconfigured" && (
        <section className="card">
          <h2>Set up this profile</h2>
          <p className="muted">
            This Chrome profile has no workspace yet. One profile is one client.
          </p>
          <form onSubmit={handleRegister}>
            <label htmlFor="client-name">Client name</label>
            <input
              id="client-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kokou"
              autoFocus
            />
            <button type="submit" disabled={busy || name.trim().length === 0}>
              {busy ? "Creating…" : "Create workspace"}
            </button>
          </form>
          {error && <p className="error">{error}</p>}
          <p className="hint">Start the local service first: pnpm dev:server</p>
        </section>
      )}

      {status?.status === "connected" && status.workspace && (
        <>
          <section className="card">
            <h2>{status.workspace.name}</h2>
            <dl className="facts">
              <div>
                <dt>Workspace</dt>
                <dd title={status.workspace.id}>{status.workspace.id.slice(0, 10)}…</dd>
              </div>
              <div>
                <dt>Daily limit</dt>
                <dd>{status.workspace.settings?.dailyLimit ?? "—"}</dd>
              </div>
              <div>
                <dt>Resume folder</dt>
                <dd>{status.workspace.rootPath ? "configured" : "not set"}</dd>
              </div>
            </dl>
          </section>

          <section className="card">
            <h2>Page access</h2>
            <p className="muted">Checks that this extension can read the current tab.</p>
            <button onClick={handleTestPage} disabled={busy}>
              {busy ? "Reading…" : "Test current page"}
            </button>
            {page?.ok && (
              <div className="result">
                <strong>{page.title}</strong>
                <span className="muted">{page.url}</span>
              </div>
            )}
            {page && !page.ok && <p className="error">{page.error}</p>}
          </section>

          <JobCapture />
          <AutofillPanel />
        </>
      )}

      {status?.status === "offline" && (
        <section className="card">
          <h2>Local service offline</h2>
          <p className="muted">
            ApplyPilot cannot reach <code>{status.apiOrigin || "the local service"}</code>.
          </p>
          <p className="hint">Start it with: pnpm dev:server</p>
          <button onClick={() => void refresh()}>Retry</button>
          {status.error && <p className="error">{status.error}</p>}
        </section>
      )}

      {status?.status === "unauthorized" && (
        <section className="card">
          <h2>Token not recognised</h2>
          <p className="muted">
            This profile&apos;s token is not registered on the local service.
          </p>
          <button onClick={() => void refresh()}>Retry</button>
          {status.error && <p className="error">{status.error}</p>}
        </section>
      )}

      <footer>
        <a href="#" onClick={(e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); }}>
          Settings
        </a>
        <button className="link" onClick={() => void refresh()}>
          Refresh
        </button>
      </footer>
    </main>
  );
}

function Header({ status }: { status: StatusResponse["status"] | "loading" }) {
  return (
    <header className="head">
      <div className="brand">
        <StatusDot status={status} />
        <span>ApplyPilot</span>
      </div>
      <span className="muted small">
        {status === "connected"
          ? "connected"
          : status === "offline"
            ? "offline"
            : status === "unauthorized"
              ? "unauthorized"
              : status === "loading"
                ? "checking"
                : "not set up"}
      </span>
    </header>
  );
}

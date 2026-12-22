import { useEffect, useState } from "react";
import { APP_NAME, MESSAGES } from "@applypilot/constants";
import type { StatusResponse } from "@applypilot/shared-types";
import { testPageAccess, type PageAccessResult } from "../../lib/api";
import { APP_LOGO_DATA_URI } from "../../lib/brand";
import JobCapture from "./JobCapture";

type Phase = "loading" | "ready";

function send<T>(message: unknown): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

const STATUS_LABEL: Record<StatusResponse["status"] | "loading", string> = {
  connected: "Connected",
  offline: "Offline",
  unauthorized: "Token not recognised",
  unconfigured: "Not set up",
  loading: "Checking…",
};

function statusTone(status: StatusResponse["status"] | "loading"): string {
  if (status === "connected") return "ok";
  if (status === "offline") return "bad";
  if (status === "unauthorized") return "warn";
  return "idle";
}

function Icon({ name }: { name: "shield" | "external" | "refresh" | "screen" }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  if (name === "shield") {
    return (
      <svg {...common}>
        <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6L12 3Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }
  if (name === "external") {
    return (
      <svg {...common}>
        <path d="M14 4h6v6M20 4 10 14M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
      </svg>
    );
  }
  if (name === "screen") {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

function openSettings(hash = ""): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) });
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<PageAccessResult | null>(null);
  const [testing, setTesting] = useState(false);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    setTesting(true);
    setPage(null);
    try {
      setPage(await testPageAccess());
    } finally {
      setTesting(false);
    }
  }

  const statusKey = phase === "loading" ? "loading" : (status?.status ?? "offline");

  return (
    <main className="popup">
      <header className="head">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <img src={APP_LOGO_DATA_URI} alt="" />
          </span>
          <div>
            <div className="brand-name">{APP_NAME}</div>
            <div className="brand-sub">
              <span className={`dot ${statusTone(statusKey)}`} aria-hidden />
              {STATUS_LABEL[statusKey]}
            </div>
          </div>
        </div>
        {status?.workspace && <span className="ws-pill">{status.workspace.name}</span>}
      </header>

      {phase === "loading" && (
        <section className="card">
          <p className="muted">Checking the local service…</p>
        </section>
      )}

      {phase === "ready" && status?.status === "unconfigured" && (
        <section className="card">
          <h2>Set up this profile</h2>
          <p className="muted">This browser profile has no workspace yet. One profile = one client.</p>
          <form className="setup-form" onSubmit={handleRegister}>
            <label htmlFor="client-name">Client name</label>
            <input
              id="client-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Talib Sanni"
              autoFocus
            />
            <button type="submit" disabled={busy || name.trim().length === 0}>
              {busy ? "Creating…" : "Create workspace"}
            </button>
          </form>
          {error && <p className="error">{error}</p>}
          <p className="hint">Start the local service first: <code>pnpm dev:server</code></p>
        </section>
      )}

      {phase === "ready" && status?.status === "connected" && status.workspace && (
        <>
          <section className="card meta-card">
            <h2>Workspace</h2>
            <div className="meta-row">
              <span>{status.workspace.name}</span>
              <span className="dot-sep" aria-hidden />
              <span>Daily limit {status.workspace.settings?.dailyLimit ?? "—"}</span>
              <span className="dot-sep" aria-hidden />
              <span>{status.workspace.rootPath ? "Resume folder set" : "No resume folder"}</span>
            </div>
          </section>

          <JobCapture />

          <section className="card quick-card">
            <div className="quick-head">
              <div>
                <h2>Answers for forms</h2>
                <p className="muted small">Salary expectation and voluntary EEO answers.</p>
              </div>
              <button type="button" className="ghost small-btn" onClick={() => openSettings("#answers")}>
                Edit
              </button>
            </div>
            <div className="quick-head">
              <div>
                <h2>Page access</h2>
                <p className="muted small">Check that ApplyPilot can read this tab.</p>
              </div>
              <button type="button" className="ghost small-btn" onClick={() => void handleTestPage()} disabled={testing}>
                {testing ? "Reading…" : "Test page"}
              </button>
            </div>
            {page?.ok && (
              <div className="result">
                <strong>{page.title}</strong>
                <span className="muted small">{page.url}</span>
              </div>
            )}
            {page && !page.ok && <p className="error">{page.error}</p>}
          </section>

          <p className="hint panel-hint">
            <Icon name="screen" />
            The ApplyPilot button appears on job pages only, when the page has an application
            form.
          </p>
        </>
      )}

      {phase === "ready" && status?.status === "offline" && (
        <section className="card">
          <h2>Local service offline</h2>
          <p className="muted">
            Cannot reach <code>{status.apiOrigin || "the local service"}</code>.
          </p>
          <p className="hint">Start it with: <code>pnpm dev:server</code></p>
          <button type="button" onClick={() => void refresh()}>Retry</button>
          {status.error && <p className="error">{status.error}</p>}
        </section>
      )}

      {phase === "ready" && status?.status === "unauthorized" && (
        <section className="card">
          <h2>Token not recognised</h2>
          <p className="muted">This profile&apos;s token is not registered on the local service.</p>
          <button type="button" onClick={() => void refresh()}>Retry</button>
          {status.error && <p className="error">{status.error}</p>}
        </section>
      )}

      <footer className="foot">
        <button type="button" className="ghost link-btn" onClick={() => openSettings()}>
          <Icon name="external" />
          Settings
        </button>
        <button type="button" className="ghost link-btn" onClick={() => void refresh()}>
          <Icon name="refresh" />
          Refresh
        </button>
      </footer>
    </main>
  );
}

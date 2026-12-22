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
  offline: "Service offline",
  unauthorized: "Token not recognised",
  unconfigured: "Not set up",
  loading: "Connecting…",
};

function statusTone(status: StatusResponse["status"] | "loading"): string {
  if (status === "connected") return "ok";
  if (status === "offline") return "bad";
  if (status === "unauthorized") return "warn";
  return "idle";
}

function Icon({ name }: { name: "settings" | "refresh" | "screen" | "sliders" | "chevron" | "info" | "alert" | "check" }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (name) {
    case "settings":
      return (
        <svg {...common}>
          <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 1 1-2.6-6.4" />
          <path d="M21 3v6h-6" />
        </svg>
      );
    case "screen":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </svg>
      );
    case "sliders":
      return (
        <svg {...common}>
          <path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0" />
          <circle cx="16" cy="6" r="2" />
          <circle cx="8" cy="12" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...common}>
          <path d="m9 6 6 6-6 6" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16h.01" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      );
  }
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
  const initial = status?.workspace?.name.trim().charAt(0).toUpperCase() || "W";

  return (
    <main className="popup">
      <header className="topbar">
        <div className="brand">
          <img className="brand-logo" src={APP_LOGO_DATA_URI} alt="" />
          <div className="brand-text">
            <span className="brand-name">{APP_NAME}</span>
            <span className="brand-status">
              <span className={`dot ${statusTone(statusKey)}`} aria-hidden />
              {STATUS_LABEL[statusKey]}
            </span>
          </div>
        </div>
        <div className="topbar-actions">
          {status?.workspace && (
            <span className="ws-chip" title={`Workspace: ${status.workspace.name}`}>
              <span className="ws-avatar">{initial}</span>
              <span className="ws-name">{status.workspace.name}</span>
            </span>
          )}
          <button
            type="button"
            className="icon-btn"
            title="Open settings"
            aria-label="Open settings"
            onClick={() => openSettings()}
          >
            <Icon name="settings" />
          </button>
        </div>
      </header>

      <div className="popup-body">
        {phase === "loading" && (
          <section className="card skeleton-card" aria-label="Loading">
            <span className="skeleton skeleton-title" />
            <span className="skeleton skeleton-line" />
            <span className="skeleton skeleton-line short" />
            <span className="skeleton skeleton-btn" />
          </section>
        )}

        {phase === "ready" && status?.status === "unconfigured" && (
          <section className="card state-card">
            <span className="state-icon">
              <Icon name="sliders" />
            </span>
            <h2>Create this profile</h2>
            <p className="muted">
              This Chrome profile has no client workspace yet. One profile holds one client.
            </p>
            <form className="setup-form" onSubmit={handleRegister}>
              <label htmlFor="client-name">Client name</label>
              <input
                id="client-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Talib Sanni"
                autoFocus
              />
              <button type="submit" className="btn btn-primary btn-block" disabled={busy || name.trim().length === 0}>
                {busy ? "Creating…" : "Create workspace"}
              </button>
            </form>
            {error && (
              <p className="error-note">
                <Icon name="alert" />
                {error}
              </p>
            )}
            <p className="hint">
              Start the local service first: <code>pnpm dev:server</code>
            </p>
          </section>
        )}

        {phase === "ready" && status?.status === "connected" && status.workspace && (
          <>
            <JobCapture />

            <section className="quick" aria-label="Shortcuts">
              <button type="button" className="quick-row" onClick={() => openSettings("#answers")}>
                <span className="quick-icon">
                  <Icon name="sliders" />
                </span>
                <span className="quick-copy">
                  <strong>Autofill answers</strong>
                  <small>Salary, website and voluntary EEO answers</small>
                </span>
                <span className="quick-arrow">
                  <Icon name="chevron" />
                </span>
              </button>
              <div className="quick-row">
                <span className="quick-icon">
                  <Icon name="screen" />
                </span>
                <span className="quick-copy">
                  <strong>Page access</strong>
                  <small>{page?.ok ? page.title : "Check that ApplyPilot can read this tab"}</small>
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void handleTestPage()}
                  disabled={testing}
                >
                  {testing ? "Testing…" : "Test page"}
                </button>
              </div>
              {page && !page.ok && (
                <p className="error-note quick-error">
                  <Icon name="alert" />
                  {page.error}
                </p>
              )}
            </section>

            <p className="popup-tip">
              <Icon name="info" />
              <span>The ApplyPilot button appears on job pages that have an application form.</span>
            </p>
          </>
        )}

        {phase === "ready" && status?.status === "offline" && (
          <section className="card state-card">
            <span className="state-icon bad">
              <Icon name="alert" />
            </span>
            <h2>Local service offline</h2>
            <p className="muted">
              ApplyPilot cannot reach <code>{status.apiOrigin || "the local service"}</code>.
            </p>
            <p className="hint">
              Start it with <code>pnpm dev:server</code>, then try again.
            </p>
            {status.error && (
              <p className="error-note">
                <Icon name="alert" />
                {status.error}
              </p>
            )}
            <button type="button" className="btn btn-primary btn-block" onClick={() => void refresh()}>
              <Icon name="refresh" />
              Try again
            </button>
          </section>
        )}

        {phase === "ready" && status?.status === "unauthorized" && (
          <section className="card state-card">
            <span className="state-icon warn">
              <Icon name="alert" />
            </span>
            <h2>Token not recognised</h2>
            <p className="muted">
              This profile&apos;s token is not registered on the local service. Check the workspace in
              Settings.
            </p>
            {status.error && (
              <p className="error-note">
                <Icon name="alert" />
                {status.error}
              </p>
            )}
            <div className="btn-row">
              <button type="button" className="btn btn-primary grow" onClick={() => void refresh()}>
                <Icon name="refresh" />
                Try again
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => openSettings()}>
                Settings
              </button>
            </div>
          </section>
        )}
      </div>

      {phase === "ready" && status?.status === "connected" && (
        <footer className="popup-foot">
          <button type="button" className="btn btn-secondary btn-sm grow" onClick={() => openSettings()}>
            <Icon name="settings" />
            Settings
          </button>
          <button type="button" className="btn btn-secondary btn-sm grow" onClick={() => void refresh()}>
            <Icon name="refresh" />
            Refresh
          </button>
        </footer>
      )}
    </main>
  );
}

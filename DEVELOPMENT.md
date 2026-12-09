# Development

## Prerequisites

- Node.js 22 or newer (developed on 26)
- pnpm 10 or newer (developed on 12)
- Chrome or Chromium, for loading the unpacked extension

## First-time setup

```bash
pnpm install
pnpm build:packages
cd apps/server && pnpm exec prisma migrate dev
```

`pnpm install` runs `wxt prepare` in the extension and generates the Prisma client.

## Run the local service

```bash
pnpm dev:server
```

- Binds `127.0.0.1:7331` only.
- Health check: `curl http://127.0.0.1:7331/api/v1/health`
- Database: `apps/server/prisma/dev.db`
- Logs are written to stdout: method, path, status, duration. No bodies, no tokens.

## Run the extension

Development (hot reload):

```bash
pnpm dev:extension
```

Then in Chrome: `chrome://extensions` → Developer mode → Load unpacked →
`apps/extension/.output/chrome-mv3-dev`.

Production build:

```bash
pnpm build:extension
```

Load `apps/extension/.output/chrome-mv3` instead.

**Load it in each client's Chrome profile separately.** That is the whole isolation
model: one profile, one workspace. Do not copy the `.output` folder into a shared
location and expect isolation — the token lives in `chrome.storage.local`, which
Chrome scopes per profile.

## Smoke test (M0)

1. Start the service.
2. Load the extension in Chrome profile A.
3. Open the popup, enter a client name, click **Create workspace**.
4. Confirm the popup shows the client name, a workspace id and `Daily limit 5`.
5. Click **Test current page** — it should report the tab's title and URL.
6. Repeat steps 1–5 in Chrome profile B with a different name.
7. Confirm each profile shows only its own workspace.
8. Stop the service and reopen the popup — it must show **Local service offline**,
   not a stale success.
9. Restart the service and click **Refresh** — it must reconnect.

## API surface (M0)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/health` | none | Liveness |
| POST | `/api/v1/workspaces` | `X-Workspace-Token` | Register this profile's workspace (idempotent) |
| GET | `/api/v1/workspaces/me` | `X-Workspace-Token` | Resolve the current workspace |

A token is 32 random bytes, base64url, 43 characters. The service stores only
`sha256(token)`.

## Useful commands

| Command | Effect |
|---|---|
| `pnpm build:packages` | Compile shared workspace packages to `dist` |
| `pnpm build:server` | Compile the service to `apps/server/dist` |
| `pnpm build:extension` | Build the unpacked extension |
| `pnpm -r typecheck` | Typecheck every workspace |
| `pnpm --filter @applypilot/server exec prisma studio` | Inspect the database |

## Troubleshooting

**`EADDRINUSE`** — something else owns 7331. Set `PORT` in `apps/server/.env`, and
update the extension's API origin in Settings.

**Popup says "Token not recognised"** — the workspace row was deleted from the
database, or the DB file was replaced. In this Chrome profile, clear the extension's
storage (`chrome://extensions` → ApplyPilot → Inspect → Application → Storage) and
set the profile up again. Note this creates a new workspace; the old data stays in the
database but is unreachable.

**Reset the database** — stop the service, delete `apps/server/prisma/dev.db`, then
run `pnpm exec prisma migrate dev` again.

**Extension can't reach the service** — confirm the service is running, the port
matches the origin in Settings, and the extension has the `127.0.0.1:7331` host
permission (it is declared in `wxt.config.ts`; rebuild after changing it).

## Not implemented yet

M0 covers the handshake only. Resume folders, parsing, job capture, matching,
autofill and submission arrive in M1–M5. See `docs/CHECKLIST.md`.

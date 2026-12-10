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

## Smoke test (M1 — documents)

1. Open Settings from the popup footer.
2. In **Resume folder**, enter the absolute path to the client's folder, e.g.
   `/home/oluwaseg/Documents/Kokou`, and click **Save & scan**.
3. Expect `7 files → 4 resumes` for the Kokou folder, with no failures.
4. Each resume shows `Parsed`, its PDF/DOCX chips, name, email, location,
   headline, role count and skill group count.
5. Click **Fix fields** on one resume, change a value, save, then **Scan**. The
   correction must survive and the scan should report `4 unchanged`.
6. Wrongly paired pair? Open **Pairing tools** → split one side; then merge it back.
7. Stop the service and reopen Settings — it must show **Service offline** rather
   than stale data.

## Smoke test (M2 — job capture)

1. Reload the extension (`chrome://extensions` → ApplyPilot → **Reload**). The
   production build is in `.output/chrome-mv3`; hot reload uses `chrome-mv3-dev`.
2. Open a live Greenhouse posting, e.g.
   `https://job-boards.greenhouse.io/anthropic/jobs/5468939008`.
3. Open the popup → **Read this page**. The form must show the title, company,
   location and a description count. Nothing is saved yet.
4. Edit any field, then **Save job**. Expect `Job saved for this client` and the
   canonical URL with tracking parameters removed.
5. Click **Capture another**, read the same page again, **Save job**. Expect
   `Already captured — matched …` and the same job details.
6. Open a page that is not a job posting (e.g. `https://example.com`), **Read this
   page**. Expect a form with an error saying details could not be read; fill in
   title, company and URL and save. It must be stored as `source manual`.
7. Stop the service, then **Read this page** must not save anything and the popup
   must show the service error rather than a blank record.

## API surface

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/health` | none | Liveness |
| POST | `/api/v1/workspaces` | `X-Workspace-Token` | Register this profile's workspace (idempotent) |
| GET | `/api/v1/workspaces/me` | `X-Workspace-Token` | Resolve the current workspace |
| PUT | `/api/v1/workspaces/me/folder` | `X-Workspace-Token` | Validate and store the resume folder |
| GET | `/api/v1/documents` | `X-Workspace-Token` | List cached resumes |
| POST | `/api/v1/documents/scan` | `X-Workspace-Token` | Scan the configured folder |
| GET | `/api/v1/documents/:id` | `X-Workspace-Token` | One resume |
| PATCH | `/api/v1/documents/:id/override` | `X-Workspace-Token` | Store manual corrections |
| POST | `/api/v1/documents/merge` | `X-Workspace-Token` | Merge two cached resumes |
| POST | `/api/v1/documents/:id/split` | `X-Workspace-Token` | Split out one file format |
| GET | `/api/v1/jobs` | `X-Workspace-Token` | List captured jobs (newest first) |
| POST | `/api/v1/jobs/capture` | `X-Workspace-Token` | Create or update a job from a confirmed snapshot |
| GET | `/api/v1/jobs/:id` | `X-Workspace-Token` | One captured job |

A token is 32 random bytes, base64url, 43 characters. The service stores only
`sha256(token)`.

Scans are non-recursive, read only `.pdf` and `.docx`, and refuse to run on an empty
folder rather than clearing the cache. Cache freshness is per file: path, mtime and
size. A DOCX/PDF pair whose texts diverge below 0.995 token similarity becomes
`DRIFTED` and is surfaced with a warning.

Job capture is extract → confirm → save. The extension injects the page extractor on
demand (`activeTab` + `scripting`), the popup shows an editable draft, and only the
confirmed draft is posted. Missing title or company forces the user to fill them in;
nothing is saved silently. Duplicate precedence per workspace is external ATS ID →
canonical URL → fingerprint of normalised company + title + location. Tracking
parameters are stripped but ATS identity parameters (`gh_jid`, `token`, `for`,
`jobId`) are kept. Same company + title in a different location is a separate job and
is returned with `possibleDuplicates` rather than blocked.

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

M0–M2 cover the handshake, resume folder scanning and parsing, and job capture.
Matching, autofill and submission arrive in M3–M5. See `docs/CHECKLIST.md`.

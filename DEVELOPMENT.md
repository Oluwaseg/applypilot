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

## Smoke test (M3 — resume matching)

1. Capture a Cloud/Platform job that has a readable description (the Greenhouse
   Anthropic page used in M2 works).
2. On the saved-job panel, click **Find best resume**.
3. Expect a ranked list. Each row shows the score, band, matched/missing/unknown
   skills and short reasons. The Platform/DevOps resume must outrank the MLOps
   resume for a platform job.
4. Click **Use this resume** on a lower-ranked resume. Expect `Selected`, the tag
   `Manual choice recorded…`, and that choice surviving **Match again** only as the
   previous run — a new run starts with no selection.
5. With Free-LLM Router stopped, the list must still render and the header must say
   `Rules requirements`. Start the router and click **Match again**; the header may
   switch to `AI requirements`.
6. If every resume scores below 60, expect the amber **No strong match** notice.
   Selecting a resume is still allowed.
7. Stop the service and click **Find best resume** — an error must appear, not a
   blank ranking.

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
| GET | `/api/v1/documents/:id/file` | `X-Workspace-Token` | Version bytes for a resume upload (inside the folder only) |
| PATCH | `/api/v1/documents/:id/override` | `X-Workspace-Token` | Store manual corrections |
| POST | `/api/v1/documents/merge` | `X-Workspace-Token` | Merge two cached resumes |
| POST | `/api/v1/documents/:id/split` | `X-Workspace-Token` | Split out one file format |
| GET | `/api/v1/answer-templates` | `X-Workspace-Token` | List approved/draft answers |
| POST | `/api/v1/answer-templates` | `X-Workspace-Token` | Create an answer template |
| DELETE | `/api/v1/answer-templates/:id` | `X-Workspace-Token` | Delete an answer template |
| POST | `/api/v1/autofill/plan` | `X-Workspace-Token` | Map detected fields to the chosen resume |
| GET | `/api/v1/jobs` | `X-Workspace-Token` | List captured jobs (newest first) |
| POST | `/api/v1/jobs/capture` | `X-Workspace-Token` | Create or update a job from a confirmed snapshot |
| GET | `/api/v1/jobs/:id` | `X-Workspace-Token` | One captured job |
| GET | `/api/v1/jobs/:id/requirements` | `X-Workspace-Token` | Cached requirements (auto-extract if absent) |
| POST | `/api/v1/jobs/:id/requirements` | `X-Workspace-Token` | Extract requirements (`mode: auto\|rules\|ai`, `refresh`) |
| GET | `/api/v1/jobs/:id/match` | `X-Workspace-Token` | Latest match run, or `null` |
| POST | `/api/v1/jobs/:id/match` | `X-Workspace-Token` | Rank all parsed resumes and store a snapshot |
| POST | `/api/v1/jobs/:id/select` | `X-Workspace-Token` | Record the chosen resume on the latest run |
| POST | `/api/v1/applications` | `X-Workspace-Token` | Create an Application in FILLING from the last match selection |
| GET | `/api/v1/applications` | `X-Workspace-Token` | List applications for this workspace |
| GET | `/api/v1/applications/:id` | `X-Workspace-Token` | One application with its events |
| POST | `/api/v1/applications/:id/approve` | `X-Workspace-Token` | Issue a short-lived single-use approval token |
| POST | `/api/v1/applications/:id/verify` | `X-Workspace-Token` | Record confirmation evidence; server decides SUBMITTED / NEEDS_ATTENTION |
| POST | `/api/v1/applications/:id/submit` | `X-Workspace-Token` | User-confirmed submit attempt recorded as SUBMIT_ATTEMPT |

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

Matching is deterministic arithmetic over the parsed resumes. Requirements are
extracted once per job and cached; `auto` tries the Free-LLM Router when the
workspace allows it, validates the JSON with Zod, and falls back to the rules
extractor on any failure while recording a short reason. `mode: "ai"` surfaces the
failure instead of falling back. The scorer weights must-have coverage 0.50,
nice-to-have 0.20, title alignment 0.20 and years fit 0.10; requirements outside the
shared vocabulary are `unknown`, not `missing`, and do not lower coverage. Every
match writes a `JobMatchRun` snapshot; selecting a resume records it on the latest
run as `suggested` or `manual`. A best score below 60 is shown as "no strong match"
and never blocks a manual choice.

Autofill plans are built server-side from field descriptors the extension injects on
demand. The service resolves the chosen document by workspace token, applies the rule
table, then approved answer templates, and only then asks the LLM about fields that are
still ambiguous. AI values are always `requiresReview`; AI never receives email, phone
or already-mapped fields. Checkboxes and authorization questions without a clear option
stay empty for the human. The resume is served as bytes by `GET /documents/:id/file`
and attached as a real `File` in the page; a failed download or unconfirmed upload is a
hard stop. Open shadow roots are traversed; embedded iframes are counted and reported
instead of being silently skipped. No plan can reference another workspace's document.

## Smoke test (M4 — autofill)

1. Capture a job (M2), rank the resumes and choose one (M3). The popup keeps the last
   captured job as the autofill target even after you navigate away and reopen it.
2. Open the employer's application form in the active tab. Open the popup and confirm
   the **Autofill application** card names that job and the chosen resume.
3. Click **Scan this application form**. Expect filled / needs-review / needs-you /
   required-gap counts and a field list; text fields show the matched profile value.
4. Click **Fill this form**. Expect the page's name, email, phone, location, links,
   current role and resume input to be populated. React-controlled inputs must not
   revert on blur.
5. Any field listed under **Needs you** must remain empty on the page. A required gap
   must show the red **Submission is blocked** notice, and nothing may be submitted.
6. With the Free-LLM Router stopped or AI disabled, the known fields must still fill;
   open questions stay under **Needs you** and a warning explains why.
7. Stop the service and click **Scan this application form** — an error must appear,
   not an empty plan.

## Smoke test (M5 — approval, submission, tracking)

1. After a successful M4 fill, open the popup's **History** card. Expect the application
   for this job to appear with status `FILLING` or `NEEDS_REVIEW` and the chosen resume's
   version listed.
2. Click **Approve**. Expect a one-time confirmation: the approval is single-use and
   expires shortly. Nothing is submitted yet.
3. Submit the form through the page's own submit button (the extension does not click it
   for you). Then confirm in the popup: paste the confirmation URL or success text.
4. Expect the server to record `SUBMITTED` only when the evidence matches (Greenhouse
   confirmation URL pattern or success text). With no evidence or a mismatch, expect
   `NEEDS_ATTENTION` and nothing counted toward the daily limit.
5. Open the same job again and try to apply. Expect a block before filling, showing the
   original application and its status. Duplicate attempts update the same record and
   append events — never a parallel application.
6. With the service stopped, opening an application detail must not submit anything and
   must show the service error rather than stale status.
7. History detail shows the exact `DocumentVersion` attached (file name, format, mtime),
   the match score and band, and the event list (fill, approval, submit attempt,
   confirmation).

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

M0–M4 cover the handshake, resume folder scanning and parsing, job capture, resume
matching, and autofill planning/filling. M5 adds the application record, the
evidence-gated `SUBMITTED` rule, single-use approval, daily-limit enforcement, blocking
before filling, and the history view. Reporting, the second adapter and hardening are M6.
See `docs/CHECKLIST.md`.

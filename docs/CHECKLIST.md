# ApplyPilot — Checklist

Working tracker. `[ ]` = not done · `[x]` = done and verified · `[~]` = in progress.

Rules:
- Tick only when the behaviour is observed, not when the code is written.
- One phase at a time.
- Anything new goes to **Parking lot** at the bottom, not into the current phase.

**Progress:** M0 27/30 verified · 3 awaiting browser smoke test · M1 26/29 verified · 3 awaiting browser UI pass · M2 0% · M3 0% · M4 0% · M5 0% · M6 0%
**MVP (M0–M5):** 53 / 125

---

## M0 — Foundation

### Repository
- [x] `git init`, `.gitignore` (node_modules, storage, .env, *.db)
- [x] `pnpm-workspace.yaml` with `apps/*`, `packages/*`
- [x] Root `package.json` with workspace scripts
- [x] `packages/shared-types` compiles and is importable from both apps
- [x] `packages/validators` exports a Zod schema used by server and extension *(server-side for now; extension adopts it in M2)*
- [x] `packages/constants` holds ports, statuses, field-rule list

### Server
- [x] Express app boots on `127.0.0.1:7331`
- [x] `GET /api/v1/health` returns `{ ok, version }`
- [x] Prisma initialised against SQLite; first migration applied
- [x] Port and DB path configurable via env
- [x] Request logging without personal data
- [x] Error handler returns `{ error: { code, message } }` with no stack traces
- [x] CORS allows only `chrome-extension://<id>`
- [x] Server refuses to connect from LAN *(bound to 127.0.0.1; confirmed with `ss`)*

### Workspace handshake
- [x] Extension generates a 32-byte token on first run per profile *(verified: workspace created from popup)*
- [x] Token stored in `chrome.storage.local` *(verified: workspace registered/resolved in this profile)*
- [x] `POST /api/v1/workspaces` stores `sha256(token)` + display name
- [x] `GET /api/v1/workspaces/me` resolves token → workspace
- [x] Missing token → 401
- [x] Wrong token → 401 (constant-time compare)
- [x] Workspace guard middleware attaches `workspaceId` to context
- [x] No endpoint accepts `workspaceId` from the request body

### Extension shell
- [x] WXT + React + TS builds and loads unpacked in Chrome
- [x] Background service worker entrypoint present
- [x] Popup shell renders and shows workspace name *(verified: "Talib Sanni" shown)*
- [~] Options page shell renders *(built, not visually verified)*
- [~] Content script injects on demand via `activeTab` + `scripting` *(implemented as inline `executeScript`, needs browser check)*
- [~] Popup shows a clear "service offline" state when the server is down *(implemented, needs browser check)*
- [x] Permissions are exactly: `activeTab`, `scripting`, `storage`, localhost hosts *(confirmed in built manifest.json)*

**M0 done when:** two Chrome profiles register two workspaces, each resolves only its
own, and `/workspaces/me` rejects missing or wrong tokens.

**Status 9 Dec 2026:** server-side half verified — health, both 401 paths, CORS
allow/deny, loopback-only bind, two distinct workspaces from two tokens, full
typecheck, extension production build. The 8 `[~]` items need one manual pass in two
Chrome profiles; procedure in `DEVELOPMENT.md` § Smoke test.

---

## M1 — Documents and parsing

### Scanner
- [x] Configure `rootPath` from the options UI *(saved `/home/oluwaseg/Documents/Talib` in Settings and scanned it)*
- [x] Scan returns files without recursing outside the root *(nested folder ignored: 2 files scanned, 1 doc)*
- [~] `.pdf` and `.docx` recognised; others ignored with a count shown *(`ignored` returned by API and shown in scan summary; UI not visually checked)*
- [x] Exact-stem pairing creates one Document per resume *(7 real files → 4 documents)*
- [x] Fuzzy-stem fallback catches inconsistent naming *("Kokou Egbewatt SRE" + "…SRE_final" → one doc)*
- [x] Content-similarity fallback proposes pairs *("MLOps" + "ML Engineer" → one doc, confidence 1.0)*
- [x] Low-confidence pairs require manual confirmation *(0.75 stem pair flagged `needsReview`)*
- [~] Manual merge and split available *(API verified end-to-end; controls built, UI not visually checked)*
- [x] Cache keyed by path + mtime + size *(versions store per-format path/mtime/size)*
- [x] Editing one file re-parses only that file *(touch one DOCX → 1 updated, 3 unchanged)*

### Extraction and parsing
- [x] PDF text extraction works on the real client PDFs (no OCR needed)
- [x] DOCX text extraction works
- [x] Parser emits the full `ResumeProfile` shape
- [x] Parse output validated with Zod; invalid output → `FAILED` *(validated at parse boundary; extraction/parse failures become `FAILED`)*
- [x] Name, email, phone, location extracted correctly on all 4 real resumes
- [x] Links (LinkedIn, GitHub) extracted *(text links, plus PDF link annotations when only the label is visible)*
- [x] Work authorization captured when present
- [x] Headline captured; `targetRoles` derived from headline + filename
- [x] Skills kept grouped by their original categories *(10–11 groups per resume)*
- [x] Experience entries have title, company, location, dates, bullets *(6 roles, 1–7 bullets each, on all 4)*
- [x] `end` is `null` for "Present"
- [x] Education and languages captured *(both languages, degree, field, location)*
- [x] `derived.totalYears` computed, not parsed from prose *(11.3 years from merged date ranges)*
- [x] Missing sections become empty arrays, never `null`

### Display and drift
- [x] Options UI lists documents with parse status *(Talib card shows DOCX+PDF chips, `Parsed`, name/email/location/headline, roles and skill groups)*
- [x] Manual field corrections persist without re-parsing the file *(override survived a rescan)*
- [~] DOCX/PDF pair with differing text → `DRIFTED` and a visible warning *(backend verified; warning built, UI not visually checked)*
- [x] A corrupt file shows `FAILED` and does not block its siblings
- [x] Folder moved or missing → workspace flagged, no partial results *(400 `FOLDER_NOT_FOUND`, document list unchanged)*

**M1 done when:** the real Kokou folder yields 4 documents, all parse correctly, and a
second profile's folder stays fully separate.

**Status 9 Dec 2026:** done and verified against the real folders — Kokou is 7 files → 4
documents and Talib is 2 files → 1 document, all `PARSED`, with identity, experience,
skills and links correct. A second workspace scanning a different folder left the first
workspace's documents untouched. Empty folder is refused rather than clearing the cache.
The options page was exercised in Chrome (folder save + scan + document cards). Three
display states still need one visual pass: ignored-file count, merge/split buttons and
the `DRIFTED` warning. `/tmp/opencode/m1-demo` is prepared to show all three at once
(6 files → 4 resumes · 1 ignored · 1 failed · 1 drifted).

---

## M2 — Job capture

### Extraction
- [ ] Content script builds a page snapshot on demand
- [ ] `JobPosting` JSON-LD parsed when present
- [ ] Meta-tag fallback works
- [ ] DOM heuristics fallback works
- [ ] Greenhouse adapter identifies title, company, location, description
- [ ] Canonical URL strips tracking parameters and trailing slash
- [ ] `externalJobId` captured when the ATS exposes one
- [ ] Manual entry form produces the same record shape

### Storage and dedupe
- [ ] Job upserted per workspace
- [ ] Fingerprint computed from normalised company + title + location
- [ ] Duplicate check order: external ID → canonical URL → fingerprint
- [ ] Re-capturing the same posting returns the same job
- [ ] Same posting captured in another workspace creates a separate job
- [ ] Different location with the same title is not treated as a duplicate
- [ ] Possible duplicates are flagged, not auto-blocked

### UI
- [ ] Popup shows captured job details for confirmation
- [ ] Extraction failure offers manual entry, never a silent empty form

**M2 done when:** a live Greenhouse page captures correctly, is deduplicated on
re-capture, and an unknown site still offers manual entry.

---

## M3 — Resume matching

### Requirements
- [ ] `POST /jobs/:id/requirements` extracts must-have / nice-to-have
- [ ] Output validated; invalid shape treated as failure
- [ ] Requirements cached on the job; explicit re-extract available
- [ ] Rules-only fallback produces requirements with AI disabled

### Scoring
- [ ] Skill vocabulary with aliases (K8s = Kubernetes, etc.)
- [ ] `mustCoverage`, `niceCoverage`, `roleAlignment`, `yearsFit` computed separately
- [ ] Weights: 0.50 / 0.20 / 0.20 / 0.10
- [ ] Score identical across repeated runs
- [ ] Band thresholds: STRONG ≥ 80, POSSIBLE 60–79, WEAK < 60
- [ ] Resume `targetRoles`/`titlesHeld` influence alignment
- [ ] `unknown` requirements reported separately from `missing`

### UI
- [ ] Ranked list with score, band, matched, missing, unknown, rationale
- [ ] Top 3 always shown regardless of band
- [ ] "No strong match" state when best < 60, with manual review allowed
- [ ] Manual override selectable and recorded
- [ ] With AI off, a rules-only ranking still renders without error

**M3 done when:** the Platform/DevOps resume beats the MLOps resume for a Cloud/Platform
job, the reasons are visible, and the choice is honoured later at fill time.

---

## M4 — Autofill

### Detection
- [ ] Field descriptors include name, id, label, placeholder, aria-label, type, required
- [ ] Select options captured
- [ ] Fields inside shadow DOM and iframes handled or explicitly reported unsupported

### Mapping
- [ ] Rule table covers first/last name, email, phone, location, LinkedIn, GitHub
- [ ] Exact match outranks token match outranks fuzzy
- [ ] Values set via native setter + input/change events (React-safe)
- [ ] Select, radio, checkbox, textarea handled
- [ ] File input receives the chosen DocumentVersion
- [ ] Only ambiguous fields go to the LLM, with minimal context
- [ ] Unresolved fields stay empty and are listed as "needs you"
- [ ] Approved AnswerTemplate used before AI drafting
- [ ] AI draft always flagged `requiresReview`

### Review gate
- [ ] Review screen shows filled / needs-you / unresolved counts
- [ ] Any unresolved required field blocks submit
- [ ] Resume upload failure is a hard stop
- [ ] No value from another workspace can appear anywhere in the form

**M4 done when:** a Greenhouse form is filled correctly for the right client, ambiguous
questions are flagged rather than guessed, and a required gap blocks submission.

---

## M5 — Approval, submission, tracking

### State machine
- [ ] All statuses implemented and enforced server-side
- [ ] Every transition writes an `ApplicationEvent`
- [ ] `UNIQUE(workspaceId, jobId)` prevents parallel application records
- [ ] Reopening a failed application continues the same record

### Submission
- [ ] Approval token is short-lived and single-use
- [ ] Submission triggered through the page's own control
- [ ] Confirmation detected via URL pattern, success text, or adapter selector
- [ ] `SUBMITTED` requires evidence; otherwise `NEEDS_ATTENTION`
- [ ] Deliberately broken submission never becomes `SUBMITTED`
- [ ] `confirmationEvidence` stored on the application

### Limits and dedupe
- [ ] Daily limit counts `SUBMITTED` events only, in workspace timezone
- [ ] Limit reached blocks before filling, showing count and reset time
- [ ] Duplicate blocked at capture and again immediately before fill
- [ ] Blocked attempts recorded as events

### History
- [ ] History list with job, company, date, status
- [ ] Detail view shows the exact DocumentVersion attached
- [ ] Filter by status and date
- [ ] Duplicate attempt shows the original application

**M5 done when:** a real Greenhouse application is submitted, verified, recorded with
its document version, and a repeat attempt is blocked.

---

## M6 — Polish and reporting

- [ ] Per-workspace and global daily limits
- [ ] Stats: today / week / total by status
- [ ] CSV export per client
- [ ] Second adapter (Lever or Ashby) added without touching core modules
- [ ] AI retry with bounded backoff
- [ ] Provider/model logged; prompt bodies never logged
- [ ] Log redaction audit (no emails, phones, resume text)
- [ ] SQLite backup and restore documented and tested
- [ ] Error states reviewed for wording and next action

---

## MVP release gate

- [ ] Two workspaces, two folders, no data crossover in either direction
- [ ] Real folder → 4 correctly parsed documents
- [ ] Job captured from a live Greenhouse page
- [ ] Resume ranking explains itself and is reproducible
- [ ] Form filled with the right client's data and resume
- [ ] Approval required; nothing auto-submits
- [ ] Verified submission recorded with evidence and document version
- [ ] Duplicate blocked before filling
- [ ] Daily limit enforced on confirmed submissions
- [ ] Full workflow works with AI disabled
- [ ] Service-down state is clear and non-destructive
- [ ] No personal data in logs

---

## Parking lot (not now)

- Resume tailoring under `tailored/`
- Workday adapter
- LinkedIn / Indeed Easy Apply
- Batch or scheduled application runs
- Local dashboard
- Hosted / multi-user version
- Email alias or forwarding strategy for proof-of-work reporting
- Interview / response tracking
- Auto-follow-up emails

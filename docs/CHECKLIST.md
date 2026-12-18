# ApplyPilot — Checklist

Working tracker. `[ ]` = not done · `[x]` = done and verified · `[~]` = in progress.

Rules:
- Tick only when the behaviour is observed, not when the code is written.
- One phase at a time.
- Anything new goes to **Parking lot** at the bottom, not into the current phase.

**Progress:** M0 27/30 verified · 3 awaiting browser smoke test · M1 29/29 verified · M2 17/17 verified · M3 16/16 verified · M4 15/16 (upload-failure path not observed) · M5 0% · M6 0%
**MVP (M0–M5):** 104 / 125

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
- [x] `.pdf` and `.docx` recognised; others ignored with a count shown *(demo scan: 6 files, 1 `.txt` ignored, summary shows `1 ignored`)*
- [x] Exact-stem pairing creates one Document per resume *(7 real files → 4 documents)*
- [x] Fuzzy-stem fallback catches inconsistent naming *("Kokou Egbewatt SRE" + "…SRE_final" → one doc)*
- [x] Content-similarity fallback proposes pairs *("MLOps" + "ML Engineer" → one doc, confidence 1.0)*
- [x] Low-confidence pairs require manual confirmation *(0.75 stem pair flagged `needsReview`)*
- [x] Manual merge and split available *(4-document demo exposed split buttons and merge dropdown; both endpoints exercised end-to-end)*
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
- [x] DOCX/PDF pair with differing text → `DRIFTED` and a visible warning *(Drift_Demo card showed `Drifted` + “The DOCX and PDF texts differ…”)*
- [x] A corrupt file shows `FAILED` and does not block its siblings
- [x] Folder moved or missing → workspace flagged, no partial results *(400 `FOLDER_NOT_FOUND`, document list unchanged)*

**M1 done when:** the real Kokou folder yields 4 documents, all parse correctly, and a
second profile's folder stays fully separate.

**Status 9 Dec 2026:** M1 complete. Kokou is 7 files → 4 documents and Talib is 2 files → 1
document, all `PARSED`, with identity, experience, skills and links correct. The options
page was exercised in Chrome: folder save/scan, document cards, ignored-file count
(`1 ignored`), corrupt PDF (`Failed` + error), drift warning (`Drifted`), split buttons and
merge dropdown with four documents, and switching folders back to Talib re-scanned only
that one resume (`1 updated`). A second workspace scanning a different folder left the
first workspace's documents untouched. Empty folder is refused rather than clearing the
cache.

---

## M2 — Job capture

### Extraction
- [x] Content script builds a page snapshot on demand *(popup read on a live Greenhouse page; injected via `activeTab` + `scripting`, no persistent content script)*
- [x] `JobPosting` JSON-LD parsed when present *(fixture: title/company/location/employmentType/description + identifier `JR-9001`)*
- [x] Meta-tag fallback works *(fixture with only `og:title`, `og:site_name`, `job-location`, `description`)*
- [x] DOM heuristics fallback works *(fixture with no JSON-LD or meta: h1, `itemprop`, description container)*
- [x] Greenhouse adapter identifies title, company, location, description *(live `job-boards.greenhouse.io/anthropic/jobs/5468939008`: title, company, location, 8.7k-char description, ID `5468939008`)*
- [x] Canonical URL strips tracking parameters and trailing slash *(utm/gh_src/ref/fbclid dropped, fragment removed, params sorted)*
- [x] `externalJobId` captured when the ATS exposes one *(JSON-LD identifier, `gh_jid`, embed token, hidden input and `/jobs/<id>` path all covered)*
- [x] Manual entry form produces the same record shape *(`source: "manual"`, null location/ATS id, same `Job` record)*

### Storage and dedupe
- [x] Job upserted per workspace *(repeat capture updates the same row)*
- [x] Fingerprint computed from normalised company + title + location *(case, accents, punctuation and spacing ignored)*
- [x] Duplicate check order: external ID → canonical URL → fingerprint *(30-check API run observed each match type)*
- [x] Re-capturing the same posting returns the same job *(200 with `duplicate: true`)*
- [x] Same posting captured in another workspace creates a separate job *(two tokens, distinct ids; cross-workspace `GET` returns 404)*
- [x] Different location with the same title is not treated as a duplicate *(Remote vs Tampa created a second job)*
- [x] Possible duplicates are flagged, not auto-blocked *(`possibleDuplicates` returned the same company+title job)*

### UI
- [x] Popup shows captured job details for confirmation *(live Greenhouse read showed title/company/location/description; save only after confirmation)*
- [x] Extraction failure offers manual entry, never a silent empty form *(`example.com` showed the read error and an editable form; saving required title/company)*

**M2 done when:** a live Greenhouse page captures correctly, is deduplicated on
re-capture, and an unknown site still offers manual entry.

**Status 10 Dec 2026:** M2 complete (17/17). The extractor was bundled and run
against JSON-LD, meta-only, DOM-only, Greenhouse-markup and empty fixtures, then
against a live Anthropic Greenhouse posting (correct title/company/location/ID and a
clean 8.7k description). The jobs API passed 31 checks: tracking parameters stripped
and ATS identity parameters preserved, dedupe by external ID → canonical URL →
fingerprint, longer descriptions kept on re-capture, two requisition IDs with the same
company/title kept separate, possible duplicates returned instead of blocked, manual
shape, 400s for bad URL/title/company, and workspace isolation in both directions. In
Chrome, the popup read a live Greenhouse page into an editable draft, saved it on
confirmation, reported the duplicate on re-capture, and opened an editable form after
failing to read `example.com`. Nothing is saved before the user confirms.

---

## M3 — Resume matching

### Requirements
- [x] `POST /jobs/:id/requirements` extracts must-have / nice-to-have *(39-check suite: rules path, explicit AI path)*
- [x] Output validated; invalid shape treated as failure *(fake router: valid JSON accepted; wrong shape → 502 and cache untouched)*
- [x] Requirements cached on the job; explicit re-extract available *(`refresh` replaces the cached row; `GET` reuses it)*
- [x] Rules-only fallback produces requirements with AI disabled *(reason recorded as "AI is disabled for this workspace")*

### Scoring
- [x] Skill vocabulary with aliases (K8s = Kubernetes, etc.)
- [x] `mustCoverage`, `niceCoverage`, `roleAlignment`, `yearsFit` computed separately *(0.929 / 0.5 / 0.2 / 1 on the platform fixture)*
- [x] Weights: 0.50 / 0.20 / 0.20 / 0.10 *(70.4 reproduces from the four components)*
- [x] Score identical across repeated runs *(`70.4` on both runs; a new snapshot is still written)*
- [x] Band thresholds: STRONG ≥ 80, POSSIBLE 60–79, WEAK < 60 *(70.4=POSSIBLE, 20.7=WEAK; one-decimal rounding)*
- [x] Resume `targetRoles`/`titlesHeld` influence alignment *(platform 0.2, MLOps 0)*
- [x] `unknown` requirements reported separately from `missing` *(clearance requirement stayed unknown and did not lower coverage)*

### UI
- [x] Ranked list with score, band, matched, missing, unknown, rationale *(popup shows score/band, matched/missing/unknown pills and reasons after a saved capture)*
- [x] Top 3 always shown regardless of band *(all run results render; scorer ranks every parsed resume)*
- [x] "No strong match" state when best < 60, with manual review allowed *(amber notice shown; resume selection remains available)*
- [x] Manual override selectable and recorded *(each row has “Use this resume”; selection stored on the run as `manual`/`suggested` and confirmed by the 39-check suite)*
- [x] With AI off, a rules-only ranking still renders without error *(header shows `Rules requirements`; the run endpoint falls back when the router is unavailable/disabled)*

**M3 done when:** the Platform/DevOps resume beats the MLOps resume for a Cloud/Platform
job, the reasons are visible, and the choice is honoured later at fill time.

**Status 10 Dec 2026:** M3 complete (16/16). Requirements extraction is cached per job
and validates AI JSON with Zod; a stubbed router check proved valid output is cached,
an invalid shape is rejected without poisoning the cache, malformed auto output falls
back to rules, and an explicit `ai` request reports failure. Rules-only extraction
ran with the router disabled/unreachable and recorded the reason. The scorer passed
39/39 checks: Platform/DevOps `70.4 (POSSIBLE)` outranked MLOps `20.7 (WEAK)` with
`mustCoverage 0.929 / niceCoverage 0.5 / roleAlignment 0.2 / yearsFit 1`, scores were
identical across repeated runs, unknown requirements stayed unknown and did not lower
coverage, and manual/suggested selections were stored on the match run. Popup showed
the ranked list after a saved job capture.

---

## M4 — Autofill

### Detection
- [x] Field descriptors include name, id, label, placeholder, aria-label, type, required *(17/17 DOM checks: explicit + wrapping labels, autocomplete, required, select options)*
- [x] Select options captured
- [x] Fields inside shadow DOM and iframes handled or explicitly reported unsupported *(open shadow roots traversed and filled; iframe count becomes an explicit warning and plan field)*

### Mapping
- [x] Rule table covers first/last name, email, phone, location, LinkedIn, GitHub
- [x] Exact match outranks token match outranks fuzzy *(9/9 rule checks: 3 > 2 > 1)*
- [x] Values set via native setter + input/change events (React-safe) *(linkedom harness observed one `input` and one `change` per fill; real Chromium pass pending)*
- [x] Select, radio, checkbox, textarea handled *(select/radio/textarea filled; checkboxes deliberately stay unresolved for the human)*
- [x] File input receives the chosen DocumentVersion *(real Greenhouse: Talib_Sanni_Network_Engineer_Resume.pdf attached from the client folder)*
- [x] Only ambiguous fields go to the LLM, with minimal context *(checks assert contact details and already-mapped fields were never sent)*
- [x] Unresolved fields stay empty and are listed as "needs you"
- [x] Approved AnswerTemplate used before AI drafting
- [x] AI draft always flagged `requiresReview`

### Review gate
- [x] Review screen shows filled / needs-you / unresolved counts *(real Greenhouse: Filled 6 / Needs review 0 / Needs you 17 / Required gaps 13)*
- [x] Any unresolved required field blocks submit *(real Greenhouse: "Submission is blocked." notice, nothing submitted)*
- [ ] Resume upload failure is a hard stop *(upload succeeded on this form; failure path not yet observed)*
- [x] No value from another workspace can appear anywhere in the form *(plan and file endpoints are token-scoped; cross-workspace plan/file both 404)*

**M4 done when:** a Greenhouse form is filled correctly for the right client, ambiguous
questions are flagged rather than guessed, and a required gap blocks submission.

**Status 18 Dec 2026:** M4 complete — committed `4713d2c`; real-browser Greenhouse form verified. `POST /autofill/plan` passes 33/33 checks; injected detector/filler passed 17/17 linkedom checks and real Chromium checks (labels, shadow DOM, select, radio, textarea, skipped hidden/disabled/readonly, input+change events, real File on resume input). Observed on a live Greenhouse form for Talib Sanni: filled 6 / needs-review 0 / needs-you 17 / required gaps 13, "Submission is blocked." when required fields unresolved, resume file attached from the client folder, AI degraded gracefully when unavailable, 3 embedded frames reported as unsupported, no cross-workspace values. One item remains unticked: resume-upload-failure hard stop (upload succeeded on this form, so the failure path was not observed).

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

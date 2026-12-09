# ApplyPilot — Roadmap

*One phase at a time. A phase is done when its acceptance criteria are observed on
the machine, not when its code compiles.*

## MVP boundary

**MVP = M0 → M5.** M6 is useful but not required to call the thing working.
Tailoring, extra adapters and batch runs come after the MVP proves itself.

---

## M0 — Foundation

**Goal:** the two halves can talk to each other and the workspace handshake works.

Deliverables

- pnpm monorepo: `apps/extension`, `apps/server`, `packages/{shared-types,validators,constants}`
- Server: Express + TS, binds `127.0.0.1:7331`, `/health`, workspace guard middleware
- Prisma + SQLite initialised; migrations run
- Extension: WXT + React scaffold, background worker, popup shell
- Token generation + `POST /workspaces` + `GET /workspaces/me`
- Shared Zod schemas for the workspace contract

Done when

- Two different Chrome profiles produce two distinct workspaces.
- `GET /workspaces/me` with no token returns 401; with the wrong token returns 401.
- The server is unreachable from another device on the LAN.

---

## M1 — Documents and parsing

**Goal:** point at a folder, get a correct, cached, parsed resume list.

Deliverables

- Folder scan with DOCX/PDF pairing (exact stem → fuzzy → content similarity)
- Text extraction for PDF and DOCX
- Parser producing the `ResumeProfile` shape; Zod-validated
- Cache keyed by path + mtime + size; per-file re-parse
- Drift detection when DOCX and PDF disagree
- Options UI: choose folder, list resumes, show parse status, manual merge/split
- Manual fix-ups persisted without re-parsing

Done when

- The real Kokou folder yields 4 documents, not 7.
- All 4 parse with correct name, email, links, groups of skills and experience.
- Editing one file and rescanning re-parses only that file.
- A folder with only PDFs works identically.
- A broken file shows `FAILED` and does not block the others.

---

## M2 — Job capture

**Goal:** turn the page you're on into a structured job record.

Deliverables

- Content script page snapshot (title, company, location, description, form fields)
- Generic extractor (JSON-LD `JobPosting`, then meta tags, then DOM heuristics)
- Greenhouse adapter
- URL normalisation + fingerprint
- Manual entry fallback
- Per-workspace duplicate check by external ID → canonical URL → fingerprint
- Job storage and retrieval

Done when

- A Greenhouse posting captures title, company, and canonical URL correctly.
- A manual entry produces the same record shape.
- Re-capturing the same posting returns the existing job, not a new one.
- A different workspace capturing the same posting gets its own record.

---

## M3 — Resume matching

**Goal:** rank the client's resumes for a job and explain the ranking.

Deliverables

- Requirement extraction via AI, validated, cached on the job
- Rules-only fallback when AI is unavailable
- Deterministic scorer with the four weighted components
- Match report: matched / missing / unknown / rationale
- UI: ranked list with scores and gaps, manual override, "no strong match" state
- Match snapshot stored on the application

Done when

- For a Cloud/Platform job, the Platform/DevOps resume outranks the MLOps resume
  for explainable, visible reasons.
- The same job and resumes always produce the same scores.
- With AI off, a lower-quality but non-crashing ranking still appears.
- Overriding the suggestion is recorded and honoured at fill time.

---

## M4 — Autofill

**Goal:** fill a real form with the right client's data, and show what's missing.

Deliverables

- Field detection and descriptor building
- Rule-based mapping (name, email, phone, location, links, authorization)
- React-safe value setting (native setter + input/change events)
- Select, radio, checkbox, textarea handling
- File upload of the chosen document version
- Ambiguous fields → LLM guesses, flagged
- Review screen: filled / needs-you / unresolved; required-field blocking
- Answer templates lookup

Done when

- A Greenhouse form fills name, email, phone, resume and simple selects correctly.
- An ambiguous question is flagged, not guessed silently.
- A required unresolved field blocks the submit action.
- No value from any other workspace can appear in the form.

---

## M5 — Approval, submission, tracking

**Goal:** submit safely, verify it, and never lie about the outcome.

Deliverables

- Application state machine with events
- Approval gate (short-lived, single-use)
- Submission via the page's own submit control
- Confirmation detection: URL pattern, success text, adapter selector
- `SUBMITTED` only on positive evidence; otherwise `NEEDS_ATTENTION`
- Event log, history UI, application detail with the attached document version
- Duplicate block at capture and again before fill
- Daily limit enforced on confirmed submissions only

Done when

- A successful Greenhouse application lands in history as `SUBMITTED` with evidence.
- A deliberately broken submission is `FAILED` or `NEEDS_ATTENTION`, never `SUBMITTED`.
- Reopening a failed application continues the same record.
- The limit blocks the 6th confirmed submission on a workspace with limit 5.
- Re-applying to a recorded job is blocked before any field is filled.

---

## M6 — Limits, reporting, hardening

**Goal:** make it pleasant to run daily and prove your work.

Deliverables

- Per-workspace and global daily limits with reset time
- Stats: today / week / total, by status
- CSV export per client (job, company, date, resume version, status)
- Second adapter (Lever or Ashby)
- Retry and backoff for AI; provider/model logging
- Log redaction audit
- Backup/restore of the SQLite file

Done when

- A week of activity exports cleanly to CSV.
- The second adapter passes the M2 and M4 criteria without touching core code.
- The log contains no email addresses, phone numbers or resume text.

---

## After the MVP

- **Resume tailoring** — job-specific copy under `tailored/`, diff review, originals
  untouched, version recorded on the application.
- More ATS adapters (Workday last; it needs accounts and multi-step wizards).
- Batch/scheduled sessions, with strict per-site rules.
- Optional local dashboard reusing the same service.
- Deeper answer bank and per-client question history.

## Ordering rules

1. Never start a phase without the previous phase's acceptance criteria observed.
2. If a phase reveals a wrong assumption, fix the document first, then the code.
3. Anything not in the current phase goes to "After the MVP".

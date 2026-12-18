# ApplyPilot — Architecture

*Status: v1.0 · supersedes the earlier single-workspace / candidate-switcher design*

## 1. Shape of the system

```
┌──────────────────────── Chrome profile (one per client) ────────────────────────┐
│  Extension — WXT + React + TypeScript                                           │
│                                                                                 │
│   content script        background (MV3 service worker)      popup / options    │
│   reads + fills DOM  →  owns token, all network calls   →    UI, review screen  │
└──────────────────────────────────┬──────────────────────────────────────────────┘
                                   │ HTTP 127.0.0.1:7331
                                   │ X-Workspace-Token: <per-profile token>
┌──────────────────────────────────▼──────────────────────────────────────────────┐
│  applypilot-server — Node + Express + TypeScript                                │
│                                                                                 │
│   workspace guard → resolves token → workspaceId (never trusted from body)      │
│   documents      → scan folders, pair DOCX/PDF, parse, cache                    │
│   jobs           → capture, normalize URL, fingerprint, dedupe                  │
│   matching       → deterministic weighted scorer + explanations                 │
│   applications   → state machine, events, daily limits                          │
│   ai adapter     → OpenAI-compatible client, retries, validation                │
│                                                                                 │
│   SQLite via Prisma · files read from configured client folders                 │
└──────────────────────────────────┬──────────────────────────────────────────────┘
                                   │ OpenAI-compatible HTTP
                        ┌──────────▼───────────┐
                        │ Free-LLM Router      │  127.0.0.1:4000
                        │ failover across      │
                        │ free providers       │
                        └──────────┬───────────┘
                                   │
                          cloud inference providers
```

Two processes on one machine. Not microservices. No Docker, no Redis, no queue
service. The extension does browser work; the service does everything else.

## 2. Why this split

- The DOM is only accessible from the extension.
- Files on disk, parsing, SQLite and AI orchestration belong outside the browser.
- MV3 service workers are killed aggressively. Everything durable lives in SQLite or
  in the workspace's own file folder, never in the worker's memory.
- A future dashboard or hosted version can reuse the service; the extension is the
  disposable part.

## 3. Workspace isolation (the most important rule)

**Identity comes from a token, not from a request field.**

1. On first run in a Chrome profile, the extension generates a random 32-byte token.
2. It stores it in `chrome.storage.local` — which Chrome already scopes per profile.
3. It registers the workspace: `POST /api/v1/workspaces` with a display name and the
   token. The server stores only `sha256(token)`.
4. Every subsequent request carries `X-Workspace-Token`.
5. Middleware resolves it to `workspaceId` and attaches it to the request context.
6. **No endpoint accepts a `workspaceId` from the client.** All repository calls take
   the id from context.
7. Cross-workspace access is not a permission check — the query shape makes it
   impossible (`WHERE workspaceId = ctx.workspaceId` is built in, not optional).

Consequences for the schema: every table that holds client data carries
`workspaceId` and is indexed on it. The unique constraint on applications is
`(workspaceId, jobId)`, which is exactly right: two clients may apply to the same
job; one client may not apply twice.

Trade-off accepted: one database file holds all clients' data, protected by
application-level scoping plus OS file permissions. If that ever feels wrong, the
escape hatch is one SQLite file per workspace (same schema, swapped connection) —
the design doesn't have to change.

## 4. Extension <-> service contract

- Base URL: `http://127.0.0.1:7331/api/v1` (port configurable).
- Bound to `127.0.0.1` only. Refuses connections from other interfaces.
- CORS allowlist: `chrome-extension://<id>` only.
- Content-Type `application/json`, except document download.
- Errors: `{ error: { code, message, details? } }` with stable codes, no stack traces.

### Why all network calls go through the background worker

Content scripts inherit the page's origin. A content script on an HTTPS job page
fetching `http://127.0.0.1` is mixed content and gets blocked. The background worker
runs on the extension origin, so it can reach localhost with an explicit
`host_permissions` entry. Rule: **content script = DOM only; background = network.**

## 5. Permissions model

| Permission | Why |
|---|---|
| `activeTab` | Temporary access to the page the user explicitly acts on |
| `scripting` | Inject content script on demand instead of blanket access |
| `storage` | Workspace token and settings cache |
| `host_permissions: 127.0.0.1:7331` | Local service |
| `host_permissions: 127.0.0.1:4000` | Free-LLM (only if called from extension) |

No `<all_urls>`. No background browsing. No `nativeMessaging`. The user opens a page
and clicks; that is the only time we touch it.

## 6. Request flow: applying to a job

```
user clicks extension on a job page
  → background injects the extractor into the active tab (executeScript,
    no persistent content script)
  → extractor returns a snapshot: JSON-LD JobPosting → meta tags → DOM
    heuristics, with a Greenhouse selector pass on greenhouse.io hosts
  → popup shows the draft for confirmation, editable, with manual entry
    when a field is missing or the page cannot be read
  → POST /jobs/capture        { url, title, company, location,
                                externalJobId, source, descriptionText }
      server canonicalises the URL, computes a fingerprint, upserts the job
  → POST /jobs/:id/requirements { mode }
      AI extracts must-have / nice-to-have when enabled; invalid or failed AI
      falls back to rules and records why; result cached on the job
  → POST /jobs/:id/match
      deterministic scorer over parsed resumes → MatchRun snapshot + gaps
  → user picks resume (default: best)
  → POST /jobs/:id/select     { documentId }
      records the choice on the latest run; manual override wins
  → user opens the employer's application form
  → background injects the field detector into the active tab (executeScript)
      returns descriptors: name, id, label, placeholder, aria-label, type,
      required, options, open shadow-DOM path; embedded iframes are reported
  → POST /autofill/plan       { jobId, documentId, fields }
      server maps against that workspace's parsed resume by rules, then approved
      answer templates, then AI only for ambiguous fields
      returns values + source + requiresReview + unresolved, plus the file to upload
  → background injects the filler with the returned values
      native setters + input/change/blur events; file input receives
      GET /documents/:id/file bytes as a File
  → popup shows review: filled / needs-you / unresolved counts
      a required unresolved field or failed resume upload blocks submission
  → POST /applications        { jobId, documentVersionId }        (M5)
      creates Application in FILLING, records event
  → POST /applications/:id/approve
  → content script submits the form
  → content script detects confirmation, reports back
  → POST /applications/:id/verify  { evidence }
      server decides SUBMITTED or NEEDS_ATTENTION, records event, checks limit
```

Capture is confirm-before-save: extraction alone never writes a job. The popup always
shows what was read, and a failed or partial extraction turns into an empty manual form
rather than a silent record. Nothing in that chain lets the browser declare success — the
server decides status from evidence.

### URL canonicalisation and duplicate precedence

Canonical URLs lowercase the scheme and host, drop the fragment, remove known tracking
parameters (`utm_*`, `gclid`, `fbclid`, `gh_src`, `ref`, …), sort the remaining query
parameters, and strip trailing slashes. ATS identity parameters (`gh_jid`, `token`, `for`,
`jobId`) are preserved, so two requisitions on one embed URL stay distinct.

Dedupe order per workspace is `externalJobId` → `canonicalUrl` → `fingerprint`
(sha256 of normalised company + title + location). A hit updates the existing row and
returns it; the popup reports which key matched. A new job whose company + title match an
existing row but whose location differs is created and returned with those rows as
`possibleDuplicates` — flagged, never auto-blocked.

## 7. AI integration

Free-LLM Router is a **provider**, behind an interface:

```ts
interface AIProvider {
  extractRequirements(job: JobListing): Promise<JobRequirements>;
  normalizeSkills(raw: string[]): Promise<string[]>;
  draftAnswer(input: AnswerInput): Promise<DraftAnswer>;
  interpretFields(fields: FormField[], profileHints: ProfileHints): Promise<FieldGuess[]>;
  health(): Promise<{ ok: boolean; model?: string }>;
}
```

Rules:

- All AI calls originate server-side. Provider credentials never reach the extension.
- Every response is validated with Zod. Invalid shape = treated as a failure.
- Timeouts, one bounded retry, then degrade. A failed or invalid requirement
  extraction falls back to rules and stores the reason; it is never cached as AI output.
- **The application must be fully usable with the AI disabled.** Capture, dedupe,
  autofill of known fields, matching (rules-only) and tracking all work without it.
- AI may not invent employment dates, certifications, degrees, work authorization or
  salary history. Drafts are constrained to facts present in the parsed profile and
  are flagged `requiresReview: true`.
- Prompts are minimised: send the relevant resume sections and the job, not phone,
  email, address or links.
- Log provider/model per call for debugging, never the full prompt body.

## 8. Resume pipeline

**Input:** a folder per workspace, e.g. `/home/<user>/Documents/Kokou/`

```
scan folder
  → group files by stem (same name, different extension)
  → classify format: PDF | DOCX
  → pair: DOCX = editable source, PDF = attachable artifact
  → extract text (pdftotext-equivalent in Node / docx text extraction)
  → parse into ResumeProfile (Zod-validated)
  → if both formats exist: compare normalised text, mark DRIFTED if they differ
  → cache keyed by path + mtime + size
```

Real-world wrinkles we must handle from day one:

- **DOCX/PDF pairs are one resume, not two.** Otherwise the matcher reports duplicates.
- **Naming is inconsistent.** Most files are `<Name>_<Role>.pdf`, but one real example
  is `KOKOU M. EGBEWATT_Senior DevOps Engineer_20261027.pdf`. Stem grouping alone is
  not enough; fall back to fuzzy stem matching + content similarity, and always let
  the user merge/split manually.
- **PDF is the default format** — most resumes arrive as PDF only.
- **Originals are immutable.** Tailored outputs go to `tailored/` and are new versions.

```
clients/Kokou/
  Kokou_Egbewatt_Resume_MLOps.docx
  Kokou_Egbewatt_Resume_MLOps.pdf
  ...
  tailored/
    MLOps__Guy-Carpenter__2026-12-09.pdf
```

## 9. Resume matching

Hybrid, but the score is deterministic. Details in `DATA-MODEL.md` §5–6.

- Requirements come from the LLM when the workspace allows it, validated with Zod and
  cached on the job. Any failure (unreachable router, invalid shape, timeout) is
  recorded and the service falls back to rules; invalid AI output is never cached.
  With AI off, the rules path runs directly.
- Rules-only extraction reads the description with the same skill vocabulary the
  resumes use, splits must-have from nice-to-have by section heading, and degrades
  gracefully when there are no headings.
- Scoring is plain arithmetic over parsed data, so the same inputs always give the
  same number and the gap list is explainable.
- Requirements with no vocabulary mapping become `unknown`, not `missing`, and do not
  lower coverage. This keeps degrees and soft skills from silently punishing a resume.
- The resume's own target signal (headline + filename role) counts toward alignment,
  because three variants of the same person exist for exactly that reason.
- Every match is stored as a `JobMatchRun` snapshot. Manual selection is recorded on
  that run and wins over the suggestion; M5 copies it onto the application.
- A threshold never hides results. Always show the top candidates; a low best score
  means "no strong match", which is information, not an error.

## 10. Form filling

1. Detect fields on demand: `input`, `select`, `textarea`, file inputs and
   contenteditable, including open shadow roots. Embedded iframes are reported as
   unsupported rather than silently skipped.
2. Build a descriptor per field: `name`, `id`, `label`, `placeholder`, `aria-label`,
   autocomplete, surrounding text, `type`, `required`, options, and a stable temporary
   id used to fill it later.
3. Map server-side against the workspace's parsed resume. A deterministic rule table
   (first/given name, last/family name, email, phone, location, LinkedIn, GitHub,
   portfolio, authorization, current role) is scored exact > token > fuzzy. The server
   resolves the document by `workspaceId + documentId`, so no value can leak between
   workspaces.
4. Approved `AnswerTemplate` rows are checked before any drafting. Only fields still
   ambiguous after rules and templates go to the LLM, and only with the descriptor plus
   the relevant profile keys — never the whole profile, phone, email or links.
5. AI output may only map a field to a known candidate key or draft an answer for an
   open question. It may not invent dates, degrees, certifications, authorization or
   salary history. Every AI result is `requiresReview: true`.
6. Anything unresolved stays empty and is listed in the review screen as "needs you".
7. File inputs get the chosen document version. The extension fetches the bytes from
   the token-scoped `GET /documents/:id/file` endpoint and constructs a real `File` in
   the page; a resume upload that cannot be confirmed is a hard stop.
8. React-controlled inputs need native setter + event dispatch, not `.value = x`.
9. Never submit while any required field is unresolved or the resume upload failed.
10. Detection and filling are injected on demand through `activeTab` + `scripting`.
    There is no persistent content script and no background browsing.

## 11. Duplicate detection

Order of precedence:

1. `externalJobId` match (same ATS requisition).
2. Canonical URL match (lowercased, tracking params stripped, trailing slash removed).
3. `(workspaceId, fingerprint)` where fingerprint = hash of normalised
   company + title + location.

Same title + company at different locations or requisition IDs is **not** a
duplicate. Ambiguous matches surface as "possible duplicate" and require a decision.

## 12. Application state machine

```
DISCOVERED → DUPLICATE | SKIPPED
           → MATCHING → NO_MATCH | READY
READY → FILLING → NEEDS_REVIEW → APPROVED → SUBMITTING → SUBMITTED
                                      │          │
                                      │          └→ FAILED
                                      └→ NEEDS_ATTENTION ← CAPTCHA / OTP / unknown field
```

- `SUBMITTED` requires positive evidence: confirmation URL pattern, success text, or
  an adapter-specific success selector.
- Only `SUBMITTED` counts toward the daily limit.
- Every transition writes an `ApplicationEvent`.
- Failures are resumable: reopening the same job continues the same application
  record instead of creating a second one.

## 13. Security and privacy

- Service binds `127.0.0.1`; no LAN exposure, no `0.0.0.0`.
- Token stored hashed server-side; constant-time compare.
- Resume folders are read with the OS user's own permissions; the service serves no
  files outside the configured root and never lists arbitrary directories.
- No client passwords stored, ever. If a site needs login, you are already logged in
  in that profile.
- Logs exclude resume text, contact details and tokens; they keep job ids, statuses
  and error codes.
- AI data minimisation as in §7. Since inference is cloud-based even though the
  router is local, client data does leave the machine — this is disclosed and
  configurable per workspace (`aiEnabled`).
- Deleting a workspace archives it; history is retained unless explicitly purged.

## 14. Failure modes we design for

| Failure | Behaviour |
|---|---|
| Service not running | Popup shows a clear "service offline" state; no silent fill |
| AI down / quota exhausted | Capture, match (rules only), fill known fields still work |
| Resume folder moved | Workspace flagged; rescan required; no partial matches |
| Resume edited on disk | mtime change triggers re-parse of that file only |
| ATS markup changed | Adapter falls back to generic; unresolved fields go to review |
| CAPTCHA / OTP / login wall | `NEEDS_ATTENTION`, user resolves, resumes same record |
| Confirmation not detected | `NEEDS_ATTENTION`; never auto-marked submitted |
| Duplicate attempt | Blocked before filling, with the original application shown |
| Daily limit reached | Blocked before filling, with the count and reset time |

## 15. Stack

| Layer | Choice | Why |
|---|---|---|
| Extension | WXT + React + TS | Manifest handling, HMR, multi-entry without boilerplate |
| Service | Node + Express + TS | Small, familiar, adequate for single-user |
| ORM | Prisma | Typed schema, migrations, already known |
| DB | SQLite | Single machine, relational, zero ops |
| Validation | Zod (shared package) | One schema for API + AI responses + parse output |
| PDF/DOCX | Node text extraction | Resumes are text; no OCR needed for current files |
| Monorepo | pnpm workspaces | Shared types without publishing |
| AI | Free-LLM Router | One endpoint, provider failover, swappable |

## 16. Repository layout

```
applypilot/
├── apps/
│   ├── extension/
│   │   ├── entrypoints/{background,content,popup,options}/
│   │   ├── features/{workspace,capture,matching,fill,review,history}/
│   │   └── lib/
│   └── server/
│       ├── src/
│       │   ├── modules/{workspaces,documents,jobs,applications,matching,ai}/
│       │   ├── adapters/{generic,greenhouse}/
│       │   ├── middleware/
│       │   └── config/
│       └── prisma/
├── packages/
│   ├── shared-types/
│   ├── validators/
│   └── constants/
├── docs/
└── storage/            # not committed; local runtime data
```

## 17. Deliberately excluded

Redis, BullMQ, Docker, Kubernetes, GraphQL, a separate microservice per concern, a
hosted database, authentication for multiple humans, cloud file storage, and an
in-app candidate switcher. Each of these solves a problem we do not have yet, and
each would make the first version harder to finish and debug.

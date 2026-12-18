# ApplyPilot — Decision Log

*Append-only. Each entry records what changed and why. Newest at the top.*

Format: ID · date · decision · context · consequences.

---

## ADR-016 · 2026-12-18 · M5: application record, single-use approval, evidence-gated SUBMITTED

**Decision:** M5 introduces the `Application` record (one per `workspaceId + jobId`) with an evidence-based state machine, a short-lived single-use approval token, and an append-only `ApplicationEvent` audit trail. The extension never auto-submits: the user triggers the page's own submit control, then confirms submission and confirms/pastes the confirmation evidence. The server decides `SUBMITTED` only when evidence matches (URL pattern, success text, or adapter success selector); otherwise `NEEDS_ATTENTION`. Only `SUBMITTED` counts toward the daily workspace limit, which is checked before filling. Duplicate attempts update the same record and are blocked before filling, showing the original application.

**Context:** ADR-008 (human approval before every submission) and ADR-002 (evidence-based status) are now implemented in code. M4 produces filled values; M5 owns the gate, the evidence, and the tracking.

**Consequences:** Each job can have at most one application per workspace. Reopening a failed or attention-needing application continues the same record and appends events — never a parallel application. Evidence is redacted before logging (no emails, phones, resume text). The approval token expires after a short TTL and is invalidated after one use.

---

## ADR-015 · 2026-12-10 · Autofill plans are server-side; AI only interprets, never invents

**Decision:** The extension detects field descriptors on demand and posts them to
`POST /autofill/plan`. The service loads the chosen document by workspace token,
applies the deterministic rule table, then approved answer templates, and sends only
the remaining ambiguous fields to the LLM. AI may map a field to a known candidate key
or draft an answer for an open question; every AI value is `requiresReview: true`.
v1 traverses open shadow roots and reports embedded iframes as unsupported. Resume
bytes are served by a token-scoped document endpoint, not by exposing file paths.

**Context:** Mapping in the page would either put the whole profile in the content
script or duplicate the rules. Cross-workspace safety is easier to enforce when the
document id is resolved server-side. Local file paths cannot be attached to a page
file input, and AI must not receive phone, email or links just to label a field.

**Consequences:** Filling needs one planning round trip. Mapping is testable without
a browser. Cross-origin iframes remain a visible manual step instead of a silent gap.
The same plan shape is what M5 records on the application.

---

## ADR-014 · 2026-12-10 · Every ranking is a stored snapshot; selection is explicit

**Decision:** `POST /jobs/:id/match` writes a `JobMatchRun` containing the exact ranked
reports shown to the user. `POST /jobs/:id/select` records the chosen document on the
latest run as `suggested` (best score) or `manual` (user override). M5 copies that
selection and report onto the Application.

**Context:** "Why did it pick this resume?" has to be answerable after the page is gone,
and the user must be able to override the scorer without losing the original ranking.

**Consequences:** Rankings are reproducible and auditable. Re-running a match creates a
new snapshot rather than mutating history. The selected document belongs to the same
workspace as the run and is verified server-side.

---

## ADR-013 · 2026-12-10 · AI requirements are best-effort; invalid output is never cached

**Decision:** Requirement extraction validates AI output with Zod. If the router is
unreachable, times out, or returns an invalid shape, the service extracts requirements
with the rules engine and caches `source: rules` plus a `fallbackReason`. An explicit
`mode: "ai"` request surfaces the failure instead of falling back.

**Context:** Free-LLM Router is optional and can return truncated or malformed JSON.
Blocking matching on it would violate the "works with AI disabled" requirement, while
silently accepting bad JSON would poison every later score.

**Consequences:** Matching always has usable requirements. The UI can say whether they
came from AI or rules and why. Rules-only is a real path, not an emergency stub, so it
is tested on its own.

---

## ADR-012 · 2026-12-09 · Capture is extract → confirm → save

**Decision:** The extension extracts a job snapshot on demand via `scripting.executeScript`
(no persistent content script) and shows it in the popup for confirmation before calling
`POST /jobs/capture`. Extraction is layered JSON-LD → meta tags → DOM heuristics, with a
Greenhouse-specific selector pass. A failed or thin extraction opens a manual form instead
of saving an empty record.

**Context:** Job pages vary wildly and automatic extraction will sometimes be wrong. The
user is the last check before a job enters the pipeline, and a silent empty job is worse
than no job. Injecting on demand also keeps the extension inside `activeTab` + `scripting`,
with no `<all_urls>` and no background browsing.

**Consequences:** Capture is two steps, not one click to save — deliberate. URL
canonicalisation and fingerprinting live server-side so the duplicate decision cannot be
influenced by the page. ATS identity parameters are preserved during canonicalisation so
distinct requisitions on one embed URL stay distinct.

---

## ADR-011 · 2026-12-09 · One Document per logical resume; drift is text-based

**Decision:** A resume folder is grouped into `Document` records. Pairing runs exact
stem → fuzzy stem (manual review below 0.85) → content similarity (always manual
review). Each `DocumentVersion` stores its own path, mtime and size, and the most
recently edited file is the canonical text. A pair whose texts fall below 0.995 token
similarity is marked `DRIFTED`. PDF hyperlinks are read from annotations, not visible
text.

**Context:** Seven real files are four logical resumes, and tailored variants share
most of their words. A 0.92 drift threshold failed to notice a DOCX swapped for a
different tailored version (0.967 similarity); true pairs score ≈0.998. Caching one
mtime per document missed edits to the other half of a pair.

**Consequences:** Cache invalidation is per format, so editing one file re-parses one
document. A slightly edited DOCX may remain under the drift threshold until a
substantive change or a rescan with a regenerated PDF. Pairing is reversible in the UI
because heuristics will sometimes be wrong. No AI is involved in M1.

---

## ADR-010 · 2026-12-09 · MVP boundary is M0–M5

**Decision:** The MVP ends at verified submission and tracking. Limits, reporting,
the second adapter and hardening are M6, deliberately outside the MVP.

**Context:** The feature list kept growing (tailoring, batch runs, dashboards). Adding
them before the core loop works would delay the only thing that proves the idea.

**Consequences:** Tailoring is explicitly deferred even though it was requested early.
The core loop must be end-to-end usable before any of it is revisited.

---

## ADR-009 · 2026-12-09 · Resume matching is deterministic; the LLM is a parser

**Decision:** The score is arithmetic over parsed resume data and extracted job
requirements. The LLM extracts requirements and normalises aliases; it never returns
the score.

**Context:** "AI says 88%" is unstable between runs and unexplainable to the user.
You asked for an 80–85% threshold you could act on.

**Consequences:** We must maintain a skill vocabulary and keep the parser honest.
In exchange, scores are reproducible and every point is attributable to a requirement.
Bands are advisory; the top 3 are always shown.

---

## ADR-008 · 2026-12-09 · Human approval before every submission in v1

**Decision:** No automatic submission path ships in v1, not even a hidden flag.

**Context:** Browser automation is unreliable, and the cost of a wrong application is
a client relationship. A confirmation that cannot be verified must never be reported
as success.

**Consequences:** The approval gate and the evidence-based `SUBMITTED` rule are core,
not optional. Autonomous mode becomes a later, separately designed feature.

---

## ADR-007 · 2026-12-09 · First adapter is Greenhouse; targets are ATS pages

**Decision:** Build the generic extractor plus a Greenhouse adapter, operating on
employer application pages. Job boards are discovery surfaces we do not automate.

**Context:** Jobright (and similar) redirect to the employer's own ATS, so a "Jobright
adapter" would automate almost nothing. Workday needs accounts and multi-step flows.
Greenhouse forms are single-page, static and common.

**Consequences:** You keep finding jobs the way you already do and open the listing.
One adapter covers many real jobs. Workday is a later, separate effort. LinkedIn and
Indeed Easy Apply are out of scope for v1.

---

## ADR-006 · 2026-12-09 · Resumes are read from per-client folders on disk

**Decision:** Each workspace points at an existing folder. The service scans, pairs
DOCX/PDF, parses once, and caches. Originals are immutable; tailored output goes to
`tailored/` as new versions.

**Context:** Real usage: client folders already exist, mostly PDF, sometimes both
formats. Re-uploading into the extension would duplicate data and lose the folder as
the source of truth.

**Consequences:** The service needs filesystem access and must confine reads to the
configured root. Pairing heuristics are required because filenames are inconsistent
(one real file follows a different naming convention). Drift between paired formats
must be surfaced, not silently resolved.

---

## ADR-005 · 2026-12-09 · Free-LLM Router is a swappable provider, not a dependency

**Decision:** All AI goes through an `AIProvider` interface backed by the Free-LLM
Router's OpenAI-compatible endpoint. The product must work with AI disabled.

**Context:** Free inference is quota-limited, variable, and cloud-based despite the
local router. Treating it as required would make the tool fragile and would block
basic features on someone else's availability.

**Consequences:** Capture, dedupe, rules-only matching, known-field autofill and
tracking have no AI dependency. Provider credentials stay server-side. Prompts are
minimised and client data leaving the machine is disclosed per workspace.

---

## ADR-004 · 2026-12-09 · One local service, workspace-scoped by token

**Decision:** Single Express + SQLite service. Every client-owned row carries
`workspaceId`, resolved from a per-Chrome-profile token, never from a request field.

**Context:** Option B was chosen over an extension-only design because the service is
what makes folder access, parsing, durable history and future batch work possible.

**Consequences:** Isolation is enforced in application code, so the query layer must
make unscoped access impossible rather than merely discouraged. One database file
holds all clients; if that becomes unacceptable, the escape hatch is one SQLite file
per workspace behind the same schema.

---

## ADR-003 · 2026-12-09 · Tenancy is the Chrome profile, not an in-app candidate record

**Decision:** One Chrome profile = one client workspace. Remove the candidate
switcher, the "active candidate" concept, and multi-candidate UI from the design.

**Context:** Real workflow: each client already lives in their own Chrome profile with
their own sessions and folder. A shared candidate dashboard added complexity and a
class of cross-client mistakes without adding value.

**Consequences:** `chrome.storage.local` gives per-profile persistence for free. The
backend still models workspaces explicitly so a dashboard or hosted version remains
possible. Supersedes the earlier multi-candidate-in-one-workspace design.

---

## ADR-002 · 2026-12-09 · Submission is gated; status is evidence-based

**Decision:** An application is `SUBMITTED` only when the service observes
confirmation evidence. Clicking submit is not evidence.

**Context:** Filled ≠ submitted. Partially completed applications must not be counted
against limits or reported as work done.

**Consequences:** Every adapter needs a success signal. Unknown confirmation means
`NEEDS_ATTENTION`, which is a visible queue, not a silent assumption.

---

## ADR-001 · 2026-12-09 · Local-first, single machine, no hosted backend

**Decision:** Everything runs on the user's machine: extension, service, SQLite,
Free-LLM router. No cloud database, no accounts, no multi-user auth.

**Context:** Single VA, a handful of clients, sensitive documents, no revenue yet.

**Consequences:** No hosting cost or auth surface. The design keeps the service as a
clean seam in case a hosted version is ever justified. Privacy depends on the machine
and on which inference provider the router selects.

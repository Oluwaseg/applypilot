# ApplyPilot — Data Model

*Status: v1.0 · design intent. The Prisma schema is authoritative once written; this
document explains the decisions behind it.*

## 1. Entities at a glance

```
Workspace ──┬── WorkspaceSettings
            ├── Document ── DocumentVersion ── ResumeProfile
            ├── Job ── JobRequirements
            ├── Job ── JobMatchRun
            ├── Application ── ApplicationEvent
            └── AnswerTemplate

Application ── Job
            └── DocumentVersion   (the exact resume used)
```

Every client-owned row carries `workspaceId`. No exceptions.

## 2. Enum values

**ApplicationStatus**
`DISCOVERED · DUPLICATE · SKIPPED · MATCHING · NO_MATCH · READY · FILLING ·
NEEDS_REVIEW · APPROVED · SUBMITTING · SUBMITTED · FAILED · NEEDS_ATTENTION`

**DocumentKind** `RESUME · COVER_LETTER · OTHER`

**ParseStatus** `PENDING · PARSED · FAILED · DRIFTED`

**FieldSource** `RULES · LLM · MANUAL`

## 3. Workspace

| Field | Type | Notes |
|---|---|---|
| id | string | cuid |
| name | string | client display name, e.g. "Kokou" |
| tokenHash | string | sha256 of the per-profile token; unique |
| rootPath | string | absolute path to the client's resume folder |
| archivedAt | datetime? | soft archive; history retained |
| createdAt / updatedAt | datetime | |

`tokenHash` is the only credential. Losing it means re-registering the workspace,
not losing data.

### WorkspaceSettings (1:1)

| Field | Default | Notes |
|---|---|---|
| dailyLimit | 5 | confirmed submissions per local day |
| requireApproval | true | v1 has no false path in the UI |
| aiEnabled | true | per-client consent to cloud inference |
| matchThreshold | 80 | band boundary, not a filter |
| timezone | system | used for the daily limit boundary |
| targetRoles | [] | e.g. DevOps, Cloud, Platform, SRE |
| excludedCompanies | [] | matcher warns, does not hard-block |

## 4. Documents

### Document (one logical resume)

| Field | Notes |
|---|---|
| id | |
| workspaceId | |
| kind | RESUME / COVER_LETTER / OTHER |
| baseName | stem, e.g. `Kokou_Egbewatt_Resume_MLOps` |
| sourcePath | DOCX if present, else PDF |
| pdfPath / docxPath | nullable pair |
| contentHash | of the parsed text, for drift detection |
| mtime / size | cache invalidation |
| parseStatus | PENDING / PARSED / FAILED / DRIFTED |
| currentVersionId | points at the active version |

Uniqueness: `(workspaceId, sourcePath)`.

Pairing rules (implemented in the scanner, not the schema):

1. Group by exact stem first.
2. Fall back to fuzzy stem similarity (normalised, ignore case/spaces/separators).
3. Fall back to text similarity when names disagree entirely.
4. Never auto-merge on low confidence — surface the pair for manual confirmation.

### DocumentVersion

| Field | Notes |
|---|---|
| id | |
| documentId | |
| label | `base` or `tailored:<company>` |
| path | file on disk |
| format | PDF / DOCX |
| isOriginal | true for the client-supplied file |
| generatedFromVersionId | set for tailored copies |
| jobId | optional, for tailored-for-this-job versions |
| createdAt | |

Originals are immutable. Tailoring creates a new version and never touches the base.

### ResumeProfile (parse cache, 1:1 with a version)

| Field | Notes |
|---|---|
| id | |
| documentVersionId | unique |
| parserVersion | bump to invalidate all caches after parser changes |
| json | the parsed shape below |
| parsedAt | |

### The parsed resume shape

Derived from real client files. This is the contract for matching, autofill and
tailoring.

```
identity
  fullName, firstName, lastName
  email, phone, location
  links: [{ label, url }]            // linkedin, github, portfolio
  workAuthorization?                 // e.g. "Authorized to work in the US (GC EAD)"
  remotePreference?                  // "remote", "hybrid", free text

targeting
  headline                           // e.g. "MLOps Engineer | Data & ML Platform Engineer"
  targetRoles: string[]              // derived from headline + filename role token

summary: string

skills: [{ category, items: string[] }]   // grouped as written in the resume

experience: [{
  title, company, location,
  start, end,                        // end = null when "Present"
  isCurrent: boolean,
  bullets: string[]
}]

education: [{ institution, degree, field, location?, notes? }]

languages: [{ language, level }]

certifications: string[]

derived                                // computed, never parsed from prose
  totalYears: number
  titlesHeld: string[]
  companies: string[]
  skillVocabulary: string[]           // normalised aliases resolved
```

Notes:

- `skills` keeps its categories because "Cloud Platforms: AWS, Azure" carries
  different weight from "Programming: Python" during matching and tailoring.
- `targetRoles` comes from two signals: the headline and the filename role token
  (`_MLOps`, `_SRE`, `_Platform_DevOps`). Both are legitimate; both are stored.
- Missing sections are empty arrays, never `null`, so downstream code has one shape.
- `workAuthorization` is a first-class field because it is a recurring application
  question and must never be guessed.

## 5. Job and requirements

### Job

| Field | Notes |
|---|---|
| id | |
| workspaceId | jobs are captured per workspace in v1 |
| title, company, location, employmentType | |
| url, canonicalUrl | tracking params stripped (see §5.1) |
| externalJobId | from the ATS when available |
| source | `greenhouse` / `generic` / `manual` |
| descriptionText | raw text |
| fingerprint | hash(normalised company + title + location) |
| capturedAt / updatedAt | |

Indexes: `(workspaceId, fingerprint)`, `(workspaceId, canonicalUrl)`,
`(workspaceId, externalJobId)`.

### 5.1 Capture and duplicate rules

The extension injects the extractor on demand; extraction is a snapshot, not a write.
The popup confirms the draft before `POST /jobs/capture`, and a partial extraction opens
a manual form with whatever was found. Manual entries use `source = manual` and the same
record shape.

Canonicalisation: lowercase scheme/host, drop fragment, remove tracking parameters
(`utm_*`, `gclid`, `fbclid`, `gh_src`, `ref`, …), sort the remaining query parameters,
strip trailing slashes. Preserve ATS identity parameters (`gh_jid`, `token`, `for`,
`jobId`) so distinct requisitions on one embed URL do not collapse.

Precedence within a workspace: `externalJobId` → `canonicalUrl` → `fingerprint`. A match
returns the existing row and reports `matchedBy`; it does not create a second job. A new
job that shares a company + title with an existing row but has a different location is not
a duplicate: it is created and the other rows are returned as `possibleDuplicates` for the
user to judge.

### JobRequirements (cached, 1:1 with Job)

| Field | Notes |
|---|---|
| id | |
| workspaceId | every client-owned row carries it |
| jobId | unique |
| json | the validated shape below |
| source | `ai` or `rules` |
| model | provider/model string, or `rules` |
| fallbackReason | set when AI was attempted but rules were used instead; never contains prompt text |
| createdAt / updatedAt | |

```
title, company, seniority, minYears, domain
mustHave:    [{ label, category, aliases: string[] }]
niceToHave:  [{ label, category, aliases: string[] }]
responsibilities: string[]
keywords: string[]
```

Extracted once by the LLM, cached, re-extracted only on explicit request. If AI is
off, disabled for the workspace, or fails, a rules-only fallback extracts skills from
the description using the same vocabulary as the resumes. AI output is Zod-validated;
an invalid shape is never cached and is recorded as the fallback reason.

### JobMatchRun (ranking snapshot)

One row per `POST /jobs/:id/match`. Keeps the exact ranking shown to the user, so the
decision can be explained later and copied onto the application at fill time.

| Field | Notes |
|---|---|
| id | |
| workspaceId | |
| jobId | |
| resultsJson | array of match reports, sorted by score |
| requirementsSource | `ai` or `rules`, copied from the cached requirements |
| selectedDocumentId | the resume the user chose, if any |
| selectionSource | `suggested` (best score) or `manual` (user override) |
| createdAt | |

Selection is recorded on the latest run. A manual choice always wins over the
suggestion; M5 copies the selected document + report onto the `Application`.

## 6. Scoring

Deterministic. Same inputs, same score, always.

```
mustCoverage   = matched(mustHave)  / (matched + missing mustHave)
niceCoverage   = matched(niceToHave) / (matched + missing niceToHave)
roleAlignment  = best Jaccard overlap between job title tokens and
                 (resume.targetRoles ∪ titlesHeld), seniority words removed
yearsFit       = 1                        if minYears is null or totalYears >= minYears
                 0.5                      if within 2 years
                 0                        otherwise

score = 100 * (0.50*mustCoverage + 0.20*niceCoverage + 0.20*roleAlignment + 0.10*yearsFit)
```

Matching a requirement means: exact normalised token, declared alias, or a category
hit where the job lists a specific tool inside a category the resume covers. A
requirement with no vocabulary mapping (a degree, clearance, "strong communication")
is `unknown`, not `missing`; unknown requirements are excluded from the coverage
denominator so they do not silently punish an otherwise strong resume. An empty list
has coverage `1` (nothing to miss). Scores are rounded to one decimal and ranked by
score, then document id, so repeated runs are identical.

Bands: `STRONG >= 80`, `POSSIBLE 60–79`, `WEAK < 60`.

Output stored on the application and shown in the UI:

```
{ documentId, score, band, components: { mustCoverage, niceCoverage,
  roleAlignment, yearsFit }, matched[], missing[], unknown[], rationale[] }
```

- `unknown` = requirement could not be confirmed either way. Shown separately so you
  can judge it yourself.
- The top 3 resumes are always shown, regardless of band. `NO_MATCH` only when the
  best score is below 60, and it means "review manually", not "cannot apply".
- Manual selection always wins over the suggestion.

## 7. Application

| Field | Notes |
|---|---|
| id | |
| workspaceId | |
| jobId | |
| documentVersionId | the exact resume attached |
| status | see enum |
| matchScore / matchReport | snapshot at decision time |
| approvalToken | short-lived, one submission only |
| confirmationEvidence | text/URL captured at submit |
| startedAt, submittedAt | |
| createdAt / updatedAt | |

Constraints: `UNIQUE(workspaceId, jobId)`. A second attempt updates the same record
and appends events; it never creates a parallel application.

### ApplicationEvent

| Field | Notes |
|---|---|
| id, applicationId | |
| type | `STATUS_CHANGE · FIELD_FILLED · AI_DRAFT · APPROVAL · SUBMIT_ATTEMPT · CONFIRMATION · ERROR · LIMIT_BLOCK` |
| payload | JSON, redacted of personal data |
| createdAt | |

Append-only. This is the audit trail and the thing you will read when an application
goes wrong.

## 8. AnswerTemplate

| Field | Notes |
|---|---|
| id, workspaceId | |
| questionPattern | normalised question text or regex |
| answer | approved text |
| tags | `salary`, `authorization`, `why-company`, … |
| approved | true once you have accepted it |
| lastUsedAt | |

Lookup order when filling: approved template → AI draft (flagged for review) →
leave empty and ask.

### Autofill plan (ephemeral)

`POST /autofill/plan` returns a plan but does not persist it. M5 copies the plan and
review state onto the application.

```
fields: [{
  fieldId, label, type, required,
  value,                         // string, or option value for select/radio
  source: rules | template | ai,
  requiresReview,                // true for every AI value
  matchedField?                  // candidate key used by the rules/AI mapper
}]
unresolved: [{ fieldId, label, type, required }]
counts: { total, filled, needsReview, unresolved, requiredUnresolved }
file?: { documentId, versionId, fileName, mime, downloadPath }
```

`requiredUnresolved > 0` or an upload failure blocks submission. A file input is never
treated as filled just because a path was chosen; the page must confirm the File.

## 9. Storage rules

- SQLite file and resume folders live outside the repo, under `storage/` or the
  original client folder. Neither is committed.
- Resume binaries are never stored in the database; only paths and hashes.
- Document bytes are served only by the token-scoped `GET /documents/:id/file`
  endpoint, only for versions belonging to the requesting workspace, and only inside
  the configured resume folder.
- Deleting a workspace archives it. Purging requires an explicit, typed confirmation.
- Tailored versions are files under `<root>/tailored/`, with the version row pointing
  at them.

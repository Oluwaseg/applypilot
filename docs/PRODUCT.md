# ApplyPilot — Product Definition

*Status: v1.0 · 9 December 2026 · supersedes all earlier planning notes*

## The problem

Applying for jobs on someone else's behalf means repeating the same work dozens of
times: re-typing the same details, re-uploading the same resumes, answering the same
screening questions, and losing track of where you already applied. For a VA handling
several clients, there is also the constant risk of attaching the wrong person's
resume or email.

## What ApplyPilot is

A browser extension plus a local service that, for one client at a time:

1. Reads that client's resume folder from disk.
2. Captures the job listing you are looking at.
3. Ranks the client's resumes against the job description and explains the gaps.
4. Fills the application form with the client's details and the chosen resume.
5. Lets you review and approve the submission.
6. Records what was submitted, and blocks applying to the same job twice.

It does **not** find jobs for you. You find the job however you already do, open the
application page, and the tool takes over from there.

## Operating model: one Chrome profile = one client

This is the core architectural fact, not a UI preference.

- Client A has Chrome profile A, a resume folder, and an application history.
- Client B has Chrome profile B, a separate folder, and a separate history.
- There is no candidate switcher in the app. The profile *is* the candidate.
- The extension never sees another client's data, and the backend enforces that
  separation by workspace token, not by trust.

Why this matters: the two worst failure modes in this kind of tool are (a) sending
one client's resume to an employer on behalf of another, and (b) mixing up whose
application history is whose. Profile isolation makes the first nearly impossible.

## Primary user

A VA or job seeker managing a small number of clients, on their own machine, where:

- each client already has a folder of 2–6 resume variants,
- resumes are mostly PDF, sometimes DOCX,
- files are named by role variant (e.g. `_MLOps`, `_SRE`, `_Platform_DevOps`),
- the same person legitimately applies through several role-targeted resumes.

## What v1 does

| Capability | v1 |
|---|---|
| Multiple clients | Yes — one workspace per Chrome profile |
| Resume source | Folder on disk, configured once per workspace |
| Resume formats | PDF and DOCX |
| Resume matching | Deterministic weighted score with visible gaps |
| Job capture | Generic extractor + Greenhouse adapter |
| Manual job entry | Fallback when extraction fails |
| Autofill | Known fields from profile; review before submit |
| Screening questions | AI draft, always human-reviewed |
| Resume tailoring | No — later phase |
| Submission | Human approval required |
| Duplicate prevention | Per workspace, per job |
| Application history | Yes, with event log |
| Daily limits | Yes, per workspace |
| AI provider | Free-LLM Router (swappable) |
| Works without AI | Yes, for capture, fill, track, dedupe |
| Works without backend | No — required, but the popup must fail clearly, not silently |

## Core workflows

### A. First-time setup (per Chrome profile)
1. Install the extension in this profile.
2. Create a workspace (client display name).
3. Point it at the client's folder.
4. The service scans the folder, pairs DOCX/PDF, parses each resume once.
5. Review the parsed list and fix any mis-parses.

### B. Apply to a job
1. You open a job's application page.
2. Extension extracts the listing; you confirm the details.
3. Duplicate check for this workspace: already applied → stop.
4. Matcher ranks resumes; you see scores and gaps; you pick one (default = best).
5. Extension fills the form with this client's profile data.
6. You review every field and any AI-drafted answers.
7. You approve; the extension submits.
8. The extension verifies the confirmation, then records the application.
9. If confirmation cannot be verified, the application is marked `NEEDS_ATTENTION`,
   never `SUBMITTED`.

### C. Tracking
- See today's submissions against the daily limit.
- See full history with job, resume version used, status and timestamps.
- Export a per-client report (proof of work), without changing the client's email.

## Success criteria for the MVP

The MVP is done when, on your machine:

1. Two Chrome profiles each hold a separate workspace with its own resume folder.
2. Each workspace's parsed resumes are correct and independent.
3. Switching profiles never shows the other client's resumes or history.
4. A Greenhouse application page is captured with the right title/company/URL.
5. The matcher ranks the resumes and explains what is missing.
6. The form is filled with the correct client's data and chosen resume.
7. An application already submitted by that workspace is blocked.
8. A denied or failed submission is never recorded as successful.
9. A verified submission appears in history with the exact document version used.
10. The daily limit is enforced on *confirmed* submissions only.
11. With the AI service down, capture, matching, autofill and tracking still work.

## Non-goals for v1

- Finding or recommending jobs.
- Supporting every job board or ATS.
- Creating accounts on job sites.
- Bypassing CAPTCHA, OTP, email verification or bot protection.
- Automating LinkedIn/Indeed Easy Apply.
- Resume tailoring (planned, later).
- Batch/scheduled application runs.
- Multi-user or hosted deployment.
- Storing client passwords.

## Explicit limits we will not engineer around

Some sites will not be automatable. When we hit account creation, OTP, CAPTCHA, a
work-authorization attestation we cannot answer, or a form structure we don't
understand, the correct behaviour is to stop and flag it — not to improvise. A
skipped application costs you one job. A wrong application costs you the client.

## Open questions (resolved before the affected phase)

| Question | Needed by |
|---|---|
| Exact email-tracking approach for proof-of-work reporting | M6 |
| Which second adapter after Greenhouse (Lever or Ashby) | M6 |
| Whether DOCX or PDF is canonical when both exist and differ | M1 (proposed: parse both, flag drift) |

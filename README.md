# ApplyPilot

A local-first job application assistant. It reads a client's resume folder, matches
resumes against a job description, fills application forms, and records what was
submitted — running inside that client's own Chrome profile.

**Status:** M4 complete — committed `4713d2c`; real-browser Greenhouse form verified for Talib Sanni (filled 6 / needs-you 17 / required gaps 13 / submission blocked). M5 documentation done (ADR-016, API rows, smoke test); M5 code not started.
**Working name:** ApplyPilot

## Documents

| File | Purpose |
|---|---|
| `docs/PRODUCT.md` | What we're building, for whom, and what is explicitly out of scope |
| `docs/ARCHITECTURE.md` | System design, isolation model, data flow, AI integration, security |
| `docs/DATA-MODEL.md` | Entities, resume parse shape, job requirement shape, scoring |
| `docs/ROADMAP.md` | Phases M0–M6, MVP definition, acceptance criteria |
| `docs/CHECKLIST.md` | The working tracker. Tick items as they land |
| `docs/DECISIONS.md` | Decision log — what changed from the earlier plan and why |

## How we work

1. One phase at a time. No starting M2 before M1's acceptance criteria are met.
2. Every phase has a definition of done in `CHECKLIST.md`. It gets ticked only when
   the behaviour is verified, not when the code is written.
3. New ideas go to the "Later" section. They do not enter the current phase.
4. Any change to a settled decision gets an entry in `DECISIONS.md` first.

## The one-sentence version

Each Chrome profile is one client workspace; the extension captures a job and fills
the form, the local service owns resumes, matching, history and AI, and nothing is
submitted without approval in v1.

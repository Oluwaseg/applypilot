# ApplyPilot

**A local-first assistant for the repetitive parts of job applications.**

ApplyPilot is an in-progress browser extension and local service that helps a
virtual assistant or job seeker organize resumes, review job matches, and fill
application forms with less repetitive typing. It is designed to keep each
person's workspace separate and leave important decisions in human hands.

> **Work in progress:** The core resume, job capture, matching, and autofill
> workflows are implemented. Application approval, submission verification,
> and history are still being built. ApplyPilot is not yet a finished or
> production-ready application.

## Why I started building it

I work as a virtual assistant, and part of my work can involve applying for jobs
on behalf of a client. Each application can mean entering the same details
again, choosing the right resume, and answering familiar questions across
different forms. That repetition can make an already time-consuming task feel
like a hassle.

I started ApplyPilot to make those steps easier to organize and review. The goal
is not to apply blindly or replace human judgment. It is to reduce repetitive
work while helping me use the right person's information, catch unanswered
questions, and keep the person responsible in control.

## What it can do

- Scan a selected local folder for PDF and DOCX resumes.
- Capture job details from a page, with manual entry when a page cannot be read.
- Rank available resumes against a job and show the reasons and gaps.
- Detect common application fields and fill known information from the selected
  workspace.
- Suggest drafts for some ambiguous questions when AI is available; drafts are
  for review, not automatic submission.
- Keep each workspace associated with its own Chrome profile and local data.

The current job-site support is limited. ApplyPilot is not a job-search tool and
does not support every employer or application platform.

## Local-first and AI

The local service binds to `127.0.0.1` by default and stores workspace data in a
local SQLite database. Resume files are read from the folder you choose. Use a
separate Chrome profile for each workspace; the profile is the boundary that
keeps one workspace's extension data separate from another's.

AI is optional. ApplyPilot uses an OpenAI-compatible Free-LLM Router endpoint,
which defaults to a local address. I currently use a locally running model.
Matching and known-field autofill can still use rule-based logic when AI is
unavailable. If you configure a remote AI endpoint, relevant job details and
limited candidate context may be sent to that provider for AI features. Review
the endpoint and its data practices before using it with personal information.

## Current status

The project is under active development. Resume scanning, job capture, resume
matching, and form autofill are implemented; approval, verified submission,
application history, and reporting are not complete. See the
[roadmap](docs/ROADMAP.md) and [checklist](docs/CHECKLIST.md) for progress.

## Try it locally

### Requirements

- Node.js 22 or newer
- pnpm 10 or newer
- Chrome or Chromium

### Install and build

```bash
pnpm install
pnpm build:packages
pnpm --filter @applypilot/server exec prisma migrate dev
```

### Run the service and extension

From the repository root, start the local service:

```bash
pnpm dev:server
```

In another terminal, start the extension:

```bash
pnpm dev:extension
```

In Chrome, open `chrome://extensions`, enable **Developer mode**, and load the
unpacked extension from `apps/extension/.output/chrome-mv3-dev`.

The AI router defaults to `http://127.0.0.1:4000/v1`. AI features are optional;
configure `AI_BASE_URL`, `AI_MODEL`, and `AI_API_KEY` in the server environment
if your router uses different settings. For the full setup and smoke-test
instructions, see [Development](DEVELOPMENT.md).

## Safety by design

- ApplyPilot is intended to assist with applications, not submit them without
  review.
- Unclear answers should be left for a person rather than guessed silently.
- CAPTCHA, OTP, account verification, and other employer safeguards are not
  bypassed.
- Do not use it to misrepresent a candidate's qualifications or answers.

## Contributing

Contributions and feedback are welcome. You can open an issue to report a bug,
suggest an improvement, or discuss an idea before starting larger changes. For
code contributions, please read the [contribution guidelines](CONTRIBUTING.md),
keep pull requests focused, and run the relevant checks:

```bash
pnpm -r typecheck
pnpm build
pnpm build:extension
```

## License

ApplyPilot is licensed under the [MIT License](LICENSE).

## Project documentation

- [Product goals and scope](docs/PRODUCT.md)
- [Architecture and data flow](docs/ARCHITECTURE.md)
- [Development setup and smoke tests](DEVELOPMENT.md)
- [Roadmap](docs/ROADMAP.md)
- [Progress checklist](docs/CHECKLIST.md)
- [Decision log](docs/DECISIONS.md)

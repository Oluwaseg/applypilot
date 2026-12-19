# Contributing to ApplyPilot

Thanks for your interest in improving ApplyPilot. The project is still under
active development, so check the [roadmap](docs/ROADMAP.md) and
[checklist](docs/CHECKLIST.md) before starting a larger change.

## Before you start

- For bugs, open an issue with the steps to reproduce and the expected behavior.
- For a new feature or a change that affects product behavior, open an issue
  first so we can discuss scope and fit with the current roadmap.
- Keep changes focused. Update directly related documentation when behavior or
  setup instructions change.

## Protect personal data

ApplyPilot handles resumes and job application information. Please use synthetic
or anonymized data in tests, examples, screenshots, issues, and pull requests.
Do not submit real client resumes, names, contact details, workspace tokens,
`.env` files, local databases, or cloud-attachment files.

When testing AI features, be aware that prompts are sent to the configured
OpenAI-compatible endpoint. Use a local test endpoint or synthetic data unless
you have permission to share the information with that provider.

## Set up the project

See [Development](DEVELOPMENT.md) for prerequisites, installation, database
migrations, running the service and extension, and smoke-test instructions.

## Checks

Run the relevant checks before opening a pull request:

```bash
pnpm -r typecheck
pnpm build
pnpm build:extension
```

For changes limited to one package, run its focused check as well. If a browser
workflow changes, describe what you tested and include a screenshot only when it
contains no personal or client data.

## Pull requests

Please include:

- A short description of the problem and the change.
- Any relevant issue or design discussion.
- The checks you ran and their results.
- Notes about user-visible changes or documentation updates.

Preserve the project's core safety expectations: keep workspaces isolated, make
uncertainty visible, require human review, and do not bypass employer safeguards
such as CAPTCHA or verification steps.

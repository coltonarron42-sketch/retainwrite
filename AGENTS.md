<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Standing development instructions

Read the [North Star](docs/north-star.md) first, then follow the Documentation Hierarchy at the top of [PLAN.md](PLAN.md). Check every build choice against the North Star before acting. Do not duplicate stage specifications here.

## Before you implement

- Read the North Star (docs/north-star.md) first, then PLAN.md.
- Inspect existing code before writing new code.
- Stay inside the approved scope of the assignment.

## Assignment format

Every assignment must include:

- **Objective**
- **Scope**
- **Relevant files**
- **Acceptance criteria**
- **Verification**

## While you work

- Run existing tests before finishing.
- Escalate after two failed attempts on the same issue. Do not keep guessing.
- Do not introduce new dependencies or change the database schema without explicit approval.

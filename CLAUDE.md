# Alfa Systems — Working Agreement

## Scope and permissions
- Claude Code may implement only a task that is explicitly approved in a GitHub issue or pull request, or in a message that names the task.
- Production deployment is always manual. Do not merge, trigger, configure, or approve a production deploy.
- Work on a feature branch. Open a draft PR; never push directly to `main`.
- Never expose, change, or commit secrets, production settings, generated credentials, or database migrations without explicit approval.

## Before changing code
1. Read `PROJECT_CONTEXT.md`, `DEVELOPMENT_PLAN.md`, and the linked issue.
2. State the goal, acceptance criteria, files likely to change, test plan, and rollback note.
3. Ask questions when API contract, security, payment, auth, or data behavior is unclear.

## Delivery standard
- Keep changes focused and small.
- Run the repository checks and record results in the PR.
- Update `API_DOCUMENTATION.md` for a frontend/backend contract change.
- Update `TASK_TRACKER.md` or `BUG_TRACKER.md` only as an index; GitHub Issues are the source of truth.
- Do not contact external services or deploy. Request human review for production-impacting changes.

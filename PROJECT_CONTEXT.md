# Project Context

## System map
| Area | Repository / service | Responsibility |
| --- | --- | --- |
| Frontend | `ajsalvk983-dev/alfa-systems` | Static HTML, CSS, and vanilla JavaScript customer/admin UI |
| Backend | `alfa-backend` (owner not yet confirmed) | REST API, authentication, products, orders, and data |
| Frontend hosting | Netlify | Static-site previews and production hosting |
| Backend hosting | Render | API hosting |

## Frontend facts (verified 2026-12-03)
- Default branch: `main`; it is unprotected and has no rulesets.
- No package manager or build step was found.
- API base URL is configured in `api.js`; do not change it casually.
- Existing backend endpoint inventory is recorded in `API_DOCUMENTATION.md`.
- The repository already ignores `.env` files.

## Decision rules
- GitHub Issues and PRs are the execution record; Notion is the portfolio/planning view.
- A task must have acceptance criteria and a test plan before implementation.
- API, authentication, payment, admin, and production configuration changes require an explicit human decision.
- Production deployment requires manual human approval after PR review and preview validation.

## Missing connection
The backend GitHub location was supplied only as `alfa-backend`, which is not a unique GitHub address. Add its full `owner/repository` URL before using backend-specific instructions or automation.

# Development Plan

## Operating rhythm
1. Capture one outcome as a GitHub issue.
2. Add scope, acceptance criteria, risk, and a short test plan.
3. Mark it `approved` before Claude Code implements it.
4. Implement on `feature/<issue>-<slug>`; open a draft PR early.
5. Validate with automated checks and a Netlify preview.
6. Human reviews, merges, and manually approves production deployment.

## Near-term milestones
| Milestone | Outcome | Exit criteria |
| --- | --- | --- |
| M1 — Stabilize | Reliable user paths | Auth, catalogue, cart, checkout and account flows manually verified |
| M2 — Admin confidence | Safer product administration | Admin access and product CRUD acceptance tests documented |
| M3 — Contract clarity | Frontend/backend changes predictable | API contract updated for every changed endpoint |
| M4 — Quality baseline | Fast feedback | PR checks pass; key browser flows have a repeatable checklist |

## Definition of ready
- One user outcome, non-goals, acceptance criteria, affected area, risk level, and test plan.
- `approved` label present before implementation.

## Definition of done
- PR linked to its issue; checks pass; preview checked if UI changed.
- Documentation updated when behavior or API changed.
- Human approves merge and separately triggers production deployment.

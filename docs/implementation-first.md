# Implementation-first work order

Use `node scripts/backlog.mjs --implementation-plan` to list unfinished source work (partial tasks first) separately from acceptance-only tasks. This is a planning view, not permission to deploy or bypass dependency requirements. Existing `--next` remains the authorized, verified-dependency queue.

- `code_pending`: implementation still incomplete, even if earlier CI passed.
- `acceptance_pending`: source work recorded; task-specific acceptance remains.
- `verified` / `released`: existing evidence policy applies.

Complete source and integration before scheduling dedicated acceptance and physical-device tests. Routine build, regression and release safety gates remain in place. Production, private data, payments, permissions and migrations remain controlled. Never mark a feature complete based on test planning alone.

This source change isolates the fictional SQLite demo from the production entry point and lazy-loads optional live panels. Demo data and source are retained. Full demo worker conversion, server pagination, FTS and measured virtualization are not implemented by this change. The existing service worker can still precache optional chunks for offline use; lazy loading reduces initial execution, not necessarily installation-time downloads.

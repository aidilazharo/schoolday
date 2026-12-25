# Reviewed multi-platform candidate validation (SD-034)

This is a separate, **non-publishing, manual validation path** for a complete
reviewed change that cannot fit a single-platform automated-edit scope. The
existing AI candidate validator, whole-task test contract, task leases, and
automatic release gates remain unchanged. A successful reviewed candidate run
is **not** exact-main CI, a task completion receipt, or permission to integrate.

## Review and validate

1. Claim the task via the shared task lease. Start from current trusted main,
   inspect the whole change (source, tests, workflow changes, authorization
   and data handling), and run the task-specific independent non-live tests.
   Produce a single-parent draft commit on that exact base. If the change
   requires a new approval, resolve it first. Never include production
   credentials, private data, or test fixtures based on actual users.
2. Generate a **local** review receipt with
   `python3 scripts/verify-reviewed-candidate.py prepare SD-NNN BASE_SHA DRAFT_SHA`.
   Review the resulting exact file list and before/after object IDs alongside
   the actual diff. The generator does not publish, approve or sign anything.
3. Only after the integration prerequisites already in force are satisfied,
   an authorized reviewer may commit just the reviewed receipt to existing
   main at `.memory/candidate-reviews/SD-NNN.json`. This isolated metadata
   commit is the only way to establish a trusted receipt. Wait for required main CI
   and verify the release isolation gate again. Do not use a skip-CI marker.
4. Replay the draft on that receipt commit without changing any reviewed
   bytes. Generate a thin pack using the exact candidate and receipt SHAs:

   ```sh
   printf '%s\n^%s\n' "$candidate" "$base" |
     git pack-objects --stdout --revs --thin |
     base64 | tr -d '\n'
   ```

   Dispatch **Reviewed candidate checks** on main with the task ID, receipt
   SHA, candidate SHA and bounded pack. This uses no PR, branch, tag, source
   push or release execution. The workflow checks out only the exact
   main-dispatch base, does not persist checkout credentials, independently
   verifies the receipt and candidate in every job, and runs API/signalling,
   local PostgreSQL, Web/browser, Android, iOS and scheduler checks. Special
   reviewed tests for SD-039, SD-046, SD-065 and SD-092 are explicitly defined
   in the trusted workflow; do not replace these with a source-only assertion.
   Candidate workflow definitions are data in the reviewed tree; they are
   never interpreted as a workflow in this run.
5. Use the read-only `python3 scripts/check-reviewed-candidate.py --task SD-NNN --base BASE_SHA --candidate CANDIDATE_SHA --run-id RUN_ID`. It checks the exact workflow, base, candidate title, latest run attempt, all seven jobs, and required named steps; it rechecks main and the run attempt before returning. Independently verify the candidate identity in the logs, compare the reviewed patch against the acceptance criteria, and
   confirm the task lease, latest main and integration gate. Any failed,
   skipped, missing, stale or mismatched evidence is a blocker. If main moved,
   refresh the review with a new exact-base candidate. No automatic source
   push, backlog completion, release dispatch or production deployment is
   performed by this workflow. Maintain existing exact-main CI and isolation
   requirements after a separately authorized safe integration.

The verifier rejects changed review receipts, the automatic and reviewed
verification harnesses, acceptance contracts, unreviewable paths, unexpected
files or bytes, new workflows, deletion, links and file-mode changes. Every
file is pinned by both before and after Git blob IDs. It also requires an
isolated current review commit, candidate parent identity, a 60,000-character
base64 pack, a limited object/file inventory and bounded UTF-8 source. This
explicit review route is not an escape hatch for unattended proposals.
There is deliberately no receipt-generation or dispatch step in the local AI
runner. The trusted workflow's test selection must be reviewed as required
development CI evolves; never substitute it for the exact-main publishing
workflow identities.

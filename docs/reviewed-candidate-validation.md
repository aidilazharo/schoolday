# Reviewed multi-platform candidate validation (SD-034)

This is a separate, **non-publishing, independently reviewed validation path** for a complete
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
3. Before publishing the isolated receipt, store each exact reviewed after-blob
   in the same Schoolday repository using the Git Data API and verify that the
   returned SHA matches the receipt. These are detached Git objects only, not
   new branches or deployed source. Review all bytes for public-repository
   suitability before uploading any object. Only after the integration
   prerequisites already in force are satisfied,
   an authorized reviewer may commit just the reviewed receipt to existing
   main at `.memory/candidate-reviews/SD-NNN.json`. This isolated metadata
   commit is the only way to establish a trusted receipt. A single-commit
   receipt push automatically starts **Reviewed candidate checks**. Each job
   reads only the explicitly approved blob IDs from the same repository,
   verifies the bytes and mode, independently reconstructs the same
   deterministic detached child of the receipt, and checks the exact diff.
   The read-only GitHub token is passed only to the trusted verification step;
   it is not passed to candidate execution. The verifier rejects stale or mixed
   pushes and never follows blob API redirects. Wait for required main CI and
   verify the release isolation gate again before integration. Do not use a
   skip-CI marker.
4. For the automatic receipt path, reconstruct the identical candidate
   locally from the exact receipt and already reviewed blob objects:
   use the verifier's `reconstruct_receipt` with a bounded local Git blob
   reader. A manual dispatch remains supported if the automatic path is
   unavailable: replay the draft on that receipt commit without changing
   any reviewed bytes, then generate a thin pack using the exact candidate
   and receipt SHAs:

   ```sh
   printf '%s\n^%s\n' "$candidate" "$base" |
     git pack-objects --stdout --revs --thin |
     base64 | tr -d '\n'
   ```

   For manual validation only, dispatch **Reviewed candidate checks** on main with the task ID, receipt
   SHA, candidate SHA and bounded pack. This uses no PR, branch, tag, source
   push or release execution. The workflow checks out only the exact
   main-dispatch base, does not persist checkout credentials, independently
   verifies the receipt and candidate in every job, and runs API/signalling,
   local PostgreSQL, Web/browser, Android, iOS and scheduler checks. Special
   reviewed tests for SD-039, SD-046, SD-065 and SD-092 are explicitly defined
   in the trusted workflow; do not replace these with a source-only assertion.
   Candidate workflow definitions are data in the reviewed tree; they are
   never interpreted as a workflow in this run.
5. Use the read-only `python3 scripts/check-reviewed-candidate.py --task SD-NNN --base BASE_SHA --candidate CANDIDATE_SHA --run-id RUN_ID`. It checks the exact workflow, base, candidate title (manual) or exact receipt title and locally reconstructed canonical candidate (automatic), latest run attempt, all seven jobs, and required named steps; it rechecks main and the run attempt before returning. Independently verify the candidate identity in the logs, compare the reviewed patch against the acceptance criteria, and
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

The only binary exception is the independently reviewed SD-089 iOS app icon at
`apps/ios/Schoolday/Assets.xcassets/AppIcon.appiconset/AppIcon.png`. Its exact
SHA-256 and byte count are pinned in the trusted verifier; its PNG header must be
opaque 1024 × 1024 RGB with only the expected IHDR, IDAT, and IEND chunks.
Preparation, dispatch, and receipt reconstruction check the same constraints.
An unapproved byte or another binary remains rejected. Changing this exact pin
requires a separate trusted review; it cannot be changed by an application
candidate. The SHA-1 Git object identity, file mode, task scope, and all required
checks still apply.
There is deliberately no automatic review approval or receipt-generation step in the local AI runner. The trusted workflow's test selection must be reviewed as required
development CI evolves; never substitute it for the exact-main publishing
workflow identities.

# Three-slot reviewed candidate validation

The batch is a branchless, read-only CI transport. It gives the cloud coordinator
up to **three independent candidate slots** on one exact Schoolday main parent.
Each slot runs the same seven required jobs and task-specific checks as the
existing reviewed-candidate workflow. No new pull request, branch, store or
production action is created by the batch. Main integration remains one writer.

## Trust migration (one-time)

Do not integrate a candidate that changes its own verifier. The existing
`reviewed-candidate-checks.yml`, `verify-reviewed-candidate.py`,
`check-reviewed-candidate.py` and their tests remain unchanged. The new batch
workflow and helpers are a separate trust-boundary change. An authorized
maintainer must review their full diff and independent tests, verify pinned
blob identities, and approve this one-time additive installation separately.
The old transport remains available during rollout. Require all five exact
main development CI checks and fresh independent release isolation after
install. Never use the new batch as evidence for its own installation.

Pin the installed batch workflow, verifier, checker and tests, as well as the
existing legacy verifier/checker imported by them. The new workflow's offline
test compares every existing job step against the legacy workflow, allowing
only the planned matrix/transport changes. If the legacy workflow changes,
the equality test fails closed until the copies are independently reviewed.
The new workflow uses contents-read permission, no production secrets or
variables, and synthetic API endpoints. It adds no deployment or publication
permission. The installed batch helper is not included in the five required
main CI workflows.

## Prepare and validate

1. Independently prepare and review one to three permitted, single-parent
   candidates on the **same exact current main**. Do not include credentials,
   integration guards or transport files in a candidate. Run local applicable
   tests. Claim each task in the unchanged private schema-1 registry and
   acquire the existing sole main validation claim for one coordinator.
2. Build the receipt locally, listing the exact task and candidate commit
   pairs. For example:

   ```sh
   python3 scripts/reviewed-candidate-batch.py prepare "$BASE" \
     SD-016 "$CANDIDATE_A" SD-057 "$CANDIDATE_B" SD-079 "$CANDIDATE_C" \
     > /tmp/schoolday-batch.json
   ```

   This only makes a draft. Inspect every diff, exact before/after blob and
   manifest row. Upload only approved source blobs to the **existing
   Schoolday repository** (no source refs). Keep the private task/owner/claim
   plan in the private coordination repository or workspace, not in the public
   manifest.
3. Create a single detached metadata commit, parent `$BASE`, whose **sole**
   change is `.memory/candidate-batches/queue.json` (the exact prepared
   manifest). Verify its exact parent, manifest blob, full tree, sole file
   inventory and planned slots. Never batch a metadata-only tracker update as
   an application candidate. Use the private batch guard and existing main
   guard plus fresh exact-main CI and release-isolation evidence. CAS existing
   main non-force to the receipt; bind the batch's own claims to the receipt
   using the private guard, preserving every other record. Do not push this
   metadata receipt until prior required publication recovery is verified; an
   unresolved earlier source release can otherwise be superseded.
4. The push launches `Reviewed candidate batch checks`. The trusted plan job
   validates exact push parent/ref, sole receipt file, schema and one-to-three
   distinct available task IDs. Each matrix job independently reconstructs the
   selected slot from the receipt's exact parent and uploaded blob hashes;
   the resulting canonical candidate is a single child of the receipt.
   A failed slot cannot cancel another slot (`fail-fast: false`). Each job
   prints a deterministic proof with task, exact receipt, candidate and full
   Git tree. An ordinary metadata-only receipt creates no new application
   source change. The normal five exact-main CI checks still run and are
   required.
5. For a selected successful slot, the read-only checker inspects exact run
   identity, complete job inventory for all slots, the plan and every required
   step of the selected slot, unique exact proof in each selected job log,
   local deterministic candidate reconstruction, latest attempt and current
   main. Load/fetch the approved receipt and after blobs into the local Git
   object store; they need not have a remote source ref.

   ```sh
   python3 scripts/reviewed-candidate-batch-check.py \
     --task SD-016 --base "$RECEIPT" --candidate "$CANONICAL" --run-id "$RUN_ID"
   ```

   A failed unrelated slot does not invalidate a fully passed selected slot;
   cancellation, skipped/incomplete aggregate jobs, unknown inventories,
   wrong proof, stale source or mixed attempts are rejected. A partial job
   rerun that omits other jobs from the latest attempt is not accepted as an
   exact batch; rerun the entire review batch if needed.

## Single winner and stale evidence

A successful slot is **not** authorization to push. Under the existing sole
main-slot protocol, atomically hand the coordinator's validation claim to the
chosen candidate if different. Verify all five main checks for the receipt,
fresh independent exact release isolation, current source, exact private
claim and expected source candidate tree/exact reviewed after
blobs, with no open PR. Build the real integration commit whose tree equals
the selected canonical commit and whose only parent is the receipt. Recheck
and use a non-force compare-and-set main push. Honor existing production
rollout exclusion and publication policy. Keep the claim and wait for
all five main checks on the new exact source; verify release and scoped
tracker evidence as usual.

**Only the first winning source may be integrated on this receipt.** After
main changes, the other two slots are superseded; preserve their private
drafts, rebase on the new exact head, review and revalidate. Never combine
independently validated trees without another exact combined review and CI.
Three parallel slots improve preparation/validation utilization and can avoid
a failed slot blocking a successful one; they do not turn three stale
candidate validations into three proven integrations. Never weaken main CI,
store/runtime gates, or count a task complete from a candidate receipt.

No production service, secrets, branches or PRs are required. A retired local
AI host is not restarted or used by this process.

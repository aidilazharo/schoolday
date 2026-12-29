# Partial backlog completion

The December 13, 2026 Malaysia-time baseline had 53 partial tasks. SD-007 was verified against exact source a33766b3a9cab87b40438d8ed021f42943144b0e (web run 49012918711). Its acceptance criteria cover the install manifest, both hosting scopes and automated offline launch; real-device and other browser acceptance remain in SD-029.

Run `node scripts/backlog.mjs --completion-plan` to enumerate every current partial target, recursively include unfinished prerequisite tasks (even if not started), and show dependency order, acceptance criteria, evidence counts and remaining work. The output is read-only. It neither marks tasks complete nor grants permission to integrate.

Actions:
- `prerequisites`: finish and verify the listed dependencies first.
- `acceptance_review`: inspect the task-specific evidence; a green build alone is insufficient.
- `authorized_implementation`: current policy permits the normal bounded development cycle.
- `operator_review`: obtain the approvals and evidence required by the existing task scope, such as protected production database changes, identity and safeguarding or payment-provider actions. Live, physical-device and store acceptance are not required for the development count.

No task is complete solely because a patch was merged, a test was added, or a publishing workflow was skipped. Never enable deferred payment, private media, child safety, peer replication or OS enforcement features to clear the queue. Keep source and publication evidence separate.

For an operator-requested parallel batch, run
`node scripts/backlog.mjs --parallel-plan --exclude=SD-080` to omit the
Android store-listing task. `readyNow` means the listed dependencies are
verified, not that all work is authorized or safe to automate. Work already
tracked as active, acceptance review, and operator review are separated from
runner eligibility. Later waves show what could start as prerequisites are
verified. Each entry in `blockedByExcluded` lists the unfinished
`excludedPrerequisites` that block it, whether direct or further upstream.
An excluded ID that is already verified or released does not block a
dependency. The planner does not start tasks, update status, or change
the automatic runner queue.

`unlocksIfVerified` lists direct successors whose other prerequisites are
already complete, excluding out-of-scope tasks. Re-read the tracker before
starting a successor; the forecast does not mark its prerequisite verified.

The planner rejects misspelled, conflicting or unsupported options rather
than returning an unfiltered plan. Use `--exclude` with `--parallel-plan` and
omit `--platform` from parallel and completion plans, which span platforms.

Use `node scripts/backlog.mjs --explain=SD-025` to inspect one task. It reports
direct dependencies, unfinished prerequisites in dependency order, and the
open tasks that depend on it. `unlocksIfVerified` shows only downstream work
whose other prerequisites are already verified or released. That forecast
does not make the downstream task eligible for automatic execution.
`runnerBlockers` names the existing eligibility conditions that are not met
for the selected task and its unfinished prerequisites: disabled automatic
eligibility, acceptance or implementation state, status, priority, or pending
prerequisites. An empty list means only that the task is eligible under the
backlog filter; it does not confer approval or start work. The command does
not alter the backlog, run jobs, or publish anything.

### Owner-closed tasks without verification

`closed_unverified` means the owner removed a task from the active work queue
without running its outstanding device, live-service, or store checks. It
is **not** a passing acceptance result, a release marker, or completion of a
dependency. The task keeps its acceptance text, existing evidence, previous
status and outstanding check categories. The parallel plan excludes it from
work projections and lists it as an unmet prerequisite for affected tasks;
reopening it requires a separate decision. The development planner separately recognizes evidence-backed
`implementationStatus=completed` when the main-integration policy allows
it. A closure alone never satisfies a development dependency.

### Internal development with deferred verification

On December 19, the owner kept SD-001 and the other recorded closures closed
without verification and allowed their downstream work to proceed with local
development and internal tests. Real-device and live-service checks will be
done separately, with any issues reported later.

Use `node scripts/backlog.mjs --internal-plan` to plan that work. This view
honors only the listed closures in `internalDevelopment`; a closure for a different task is not implicitly approved, and a reopened
task must be handled as an unfinished prerequisite. It never puts a closed task back in the
queue. `readyForInternalReview` is the first manual development wave;
`afterInternalPrerequisites` projects later waves in dependency order. Each
task still shows its unmet direct dependencies and deferred verification
prerequisites. Review each task's scope and acceptance individually.

This does not change the ordinary parallel or completion plans, automatic
runner eligibility, acceptance evidence, or any publishing gate. Internal
tests must not be reported as physical-device or live-service verification.

### Preparation while exact CI is running

Use `node scripts/backlog.mjs --preparation-plan --exclude=SD-078,SD-034`
with the actual active task IDs. The plan ranks existing in-progress work,
unfinished partial implementations and their necessary dependency-ready
prerequisites before unrelated ready work. It does not change priority
labels or completion criteria. Its `integrationAllowed` is always
`false`: prepare independently, confirm shared task ownership, and run
non-live tests while CI finishes. Re-evaluate the latest main, tracker and
candidate diff before independently reviewed integration. No new branches,
pull requests, or publication are needed for preparation.

# SD-021: signed public offline quiz verification

The production-style Node build signs the exact manifest bytes with the existing Ed25519 signer. That manifest contains SHA-256 and byte length for each versioned public quiz. Versioned paths are immutable at the HTTP cache boundary. The signature is detached; a key identified by the service is not automatically trusted, and the client must verify it against a separately provisioned application pin before using manifest hashes.

`apps/api/tests/signed-offline-quiz.test.mjs` runs the actual content builder and Node HTTP service on localhost with disposable fictional JSON and ephemeral test keys. It checks the signed-content gate, cache headers, known-pin success, unknown key rejection, changed manifest, changed or truncated bytes, a signed payload with invalid schema or identity, valid-but-older replay, same-version substitution and retention of the previous complete build after a validation failure. The test-only reference reader is not used by any app or production route. Run `npm test` from `apps/api` or `node --test tests/signed-offline-quiz.test.mjs` there.

## Development clients

Learn → Assessments on web, Android and iOS offers the four public practice
catalogues when configured. The sign-in screen also has a separate, explicitly
public device library so a cold offline launch does not require cached account
authorization. Select that library before disconnecting to make public copies.
Account downloads never surface in that library. The web account namespace uses
the authenticated account identifier (the cookie sentinel is shared). Native
downloads use session-scoped hashes and become unavailable on session replacement.
No answer, identity or credential is sent to the content service by the quiz UI.
No scores, rewards, paid entitlements or private assessment feeds are involved.

For an authorized build only, supply the standard padded base64 DER Ed25519
public SPKI in VITE_SCHOOLDAY_QUIZ_SPKI on web, SCHOOLDAY_QUIZ_SPKI in the
Android build environment or the iOS Xcode build setting. Configure the matching
VITE_SCHOOLDAY_API_URL or SCHOOLDAY_API_URL as a bare HTTPS origin. No pin is
provided. Rotation requires a new build with the replacement pin and a new
signed download. Old signatures fail under the replacement pin. A new
signature cannot lower the stored version or policy or replace immutable
same-version bytes. Never embed signing secrets or use fixture keys in releases.

Downloads use fixed paths, reject redirects and cap input sizes. Only signed
v2 manifests with an absolute future deadline are accepted. The device's UTC
clock is checked on download, reopening and answer submission. Setting a device
clock back or deleting local application storage is outside this local guarantee.
The clients never promote unsigned subject practice data, demo quiz tables or
legacy scores into signed evidence. Installation adds an isolated store beside
those records. A catalogue upgrade migrates the validated package and rollback
checkpoint in one IndexedDB transaction, Android AtomicFile write or serialized
iOS atomic replacement. A failed verification leaves the previous version in
place. Damaged payloads can be replaced by a newly verified download meeting
the retained checkpoint. Storage is local and subject to device eviction.

## Non-live regression

Run node scripts/check-offline-practice.mjs from apps/app with Playwright
and Chromium installed. This bundles the actual Learn assessment UI with an
ephemeral test key, intercepts requests on fictional origins, exercises an
upgrade and rejected updates, restarts Chromium, corrupts the persisted
payload, verifies recovery and tests account isolation and pin replacement.
Run node scripts/check-signed-quiz-checkpoint.mjs for transaction abort and
two-tab contention. Native PracticeVaultTest and OfflinePracticeTests generate
their own disposable keys in the test process. No test pin is checked in.

## Earlier isolated verification work

The following notes describe the precursor harnesses before dashboard integration.

An isolated web candidate, `apps/app/src/signedQuizVerification.ts`, verifies
exact downloaded bytes with Web Crypto and an explicit independently supplied
SPKI pin. It binds the manifest entry and validated payload to the requested
quiz, and returns (rather than persists) the monotonic catalog checkpoint.
The caller must provide full payload-schema validation and atomically commit
both content and checkpoint while rejecting conflicting writes. Do not wire
the module to live downloads until pin provisioning, expiry and rotation,
durable checkpoint persistence, and browser support are independently verified.
The web unit test uses ephemeral keys; the existing API integration fixture
also checks interoperability against the actual signer and download route.

`node scripts/check-signed-quiz-checkpoint.mjs` from `apps/app` (with Playwright
and Chromium installed) exercises a separate, disposable IndexedDB origin
fixture. It compares the expected catalog checkpoint inside the write
transaction, atomically stores that checkpoint with the exact signed bytes,
and surfaces a conflict rather than retrying a stale candidate. It races
two tabs, restarts Chromium on the same disposable profile and origin to
verify the winning record, and aborts a later write
after the put succeeds to confirm that no partial state survives. This does
not migrate or modify either Schoolday browser database. It also does not
establish rollback resistance after browser storage deletion or binding to
a provisioned key policy. The Chromium leg of Offline browser verification runs
this fixture in CI; the fixture does not run in the Android or iOS apps.

The browser fixture now exercises `signedQuizCheckpointStore.ts` rather than
a test-only copy of the write logic. The caller supplies the open database and
a previously verified record. The helper snapshots the input, compares the
prior version inside the write transaction, and commits the bytes and version
together. Tests also cover a caller modifying the input after starting the
write, independent catalogues, and rejecting a mismatched catalogue base.
No shipped code calls this helper; production trust and storage policies are
still separate acceptance requirements.

The isolated coordinator `offlineSignedQuiz.ts` connects verification and
storage. A caller supplies the expected quiz version, its independently
trusted key, and the quiz validator. Reads return only the exact requested
version after re-verifying the saved bytes; a version miss is not an automatic
fallback. Saves snapshot the supplied bytes before asynchronous work and
report a stale concurrent update without replacing the newer record. The
Chromium fixture exercises the coordinator after browser restart as well as
the underlying transaction. The coordinator does not fetch any URL or
connect to the shipping app's storage.

The isolated coordinator requires a signed manifest v2 with an integer
`expiresAt` in UTC epoch milliseconds. At or after that timestamp it refuses
a download before writing and refuses a cached read before returning the quiz.
The local Chromium fixture exercises the exact boundary after restarting the
browser, and an expired new download leaves the previous checkpoint untouched.
Direct v1 interoperability stays available to the existing non-production
harness; the coordinator never falls back to v1 or treats HTTP TTL as expiry.
This is not a trusted-clock or clock-rollback solution. Production signing,
pin provisioning, manifest migration and native consumption remain open.

A programmatic internal-fixture mode in the content builder can emit v2
with a supplied expiry. The integration test serves the exact resulting
manifest and quiz bytes on loopback and checks acceptance immediately before
expiry and rejection at the deadline. The mode requires a fixture signing
key and is rejected in production mode. The existing CLI and production
startup still use v1.

## Optional signed deadline

The Node runtime and production content CLI accept SCHOOLDAY_MANIFEST_EXPIRES_AT_MS
as an absolute future Unix timestamp in decimal milliseconds. With an Ed25519
key this signs a v2 manifest with expiresAt. Invalid or past deadlines fail the
build. Restarting with the same setting cannot extend the deadline. Running
servers can still serve expired bytes, so consumers must enforce expiry on
download and offline reads. Rebuild with an authorized new deadline before
expiry. No deployment setting or trust pin is supplied by this change.

Production activation, release pin approval, clock policy and rollout remain separate.

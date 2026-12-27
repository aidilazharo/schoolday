# Institution sub-groups and local-first chat delivery
Automatic rankings are anonymous and computed across registered users. Ranking identifiers are scoped to the authenticated session. The deprecated visibility action cannot opt out of anonymous calculation or disclose names. Identity sharing and institution-scoped ranking are gated on verified membership and safeguarding (SD-068).
## Academic group lifecycle (planned)
See SD-069 through SD-073. Institution header Groups action and global discovery; authorized create/join; stable reusable template, distinct cohort and academic session; admin review after inactivity (30/60/90 days); new session never inherits old private history or memberships; confirmed yearly class promotion, new intake isolated and alumni transition optional. No schema or permissions for these are enabled by this change.
## Messaging (planned)
Existing group messages are remote PostgreSQL plaintext with recent-message polling; private ciphertext and local pending outbox do not constitute persistent group history. SD-050 through SD-052, SD-075 and SD-076 define local storage, cursor synchronization, receipts, encryption, optional backup, and expiry. Proposed retention: 30-day remote relay and 90-day local text/voice/photos, 30-day local video, documents until deletion subject to quota. Destructive expiry must not activate before delivery, authorization, backup expectations, reporting and legal retention are verified. Do not claim production E2EE or background offline delivery.
## Release
Verify exact-commit API integration and native/web builds, then deploy via release runner. The new rankings need no additional migration beyond the existing 010 and points migrations. Existing privacy opt-in records are not changed.

## Nearby group synchronization (SD-077)

An opted-in authorized device automatically discovers and mutually authenticates nearby compatible peers. Exchange only inventories for shared, currently authorized group sessions after checking signed, short-lived device-bound membership credentials; fail closed on expiry or known revocation. Each phone requests missing signed events and encrypted media in both directions using origin cursors and gap detection, immutable event IDs, tombstones and content hashes. Prioritize text, thumbnails and then allowed media. Prefer Wi-Fi for bulk media and BLE for discovery or small supported payloads. Resume interrupted transfers, enforce local retention and quotas, reconcile original IDs with the API when internet returns and never resurrect deleted or expired objects. Phone C can receive the same authorized content from Phone B without Phone A being present; no re-authoring or public group broadcasting. No transmission of unrelated phone photos or private files. Nearby Connections is a candidate cross-platform transport (https://developers.google.com/nearby/connections/overview); iOS background execution is limited and must be tested, with foreground resume and no force-quit delivery promise (https://developer.apple.com/documentation/multipeerconnectivity). Web uses supported transport or API fallback. This is a planned feature with physical-device/security acceptance gates, not an implemented capability.

### SD-077 reference code

`apps/api/src/group-sync-plan.mjs` compares bounded, aligned inventory pages in both directions, prioritizes tombstones and text, defers media according to byte budgets and preferences, rejects cross-session or malformed entries, quarantines conflicting revisions, and verifies bounded ciphertext chunk hashes. Synthetic tests run in the API test suite. This is not a live endpoint or a device implementation. Caller-side signed metadata and session credentials, full-object verification, durable tombstones, pagination/gap negotiation, transport and device storage are mandatory unfinished integration tasks. Do not expose raw inventories to unverified peers or deploy the planner as an authorization mechanism.

## Local-first institution and subgroup directory (SD-078)

Public institution search reads the last validated local snapshot first (IndexedDB on web and app-private atomic JSON caches on native). Check the API on first download, on view entry after 24 hours, or on explicit update. `GET /v1/institutions/MY?version=<last-version>` returns only `{unchanged:true,version}` if unchanged; otherwise returns a complete catalogue. A failed update or featured-only fallback does not replace a saved full catalogue. First launch without network and without any cached catalogue remains unavailable. The future subgroup/room catalogue must be account- and authorization-scoped; never cache private membership, group messages or credentials in this public catalogue. Subgroup implementation, scoped offline metadata and full offline application access remain gated and tracked.

## Implemented session controls (migration 019)
All three clients support named academic sessions, invitation-only groups, explicit invitations, access removal and read-only session closure. Only verified adult sub-group administrators can invite/remove or close; creating private groups also requires verified adult institution administrators. Removed private members require a fresh invitation before rejoining. A new session has a new room identifier and does not copy membership or chat history. Automatic class progression, verified enrollment, scheduled inactivity review and automatic archival remain separate unfinished features. Migration 019 and end-to-end permission checks are required before deployment.

### Public institution catalogue cache (SD-078)

The public catalogue is display/search data, not an authorization record.
Web, Android and iOS retain only the documented institution identifier, name,
kind, level, featured flag, optional state/code/canonical name, public pack
version/coverage and local refresh revision. Unknown response fields are not
stored or used in the public cache. Existing valid cached records are projected
and rewritten when read, without changing their revision or freshness; malformed
entries are discarded so a later fetch can recover them. Native writers compare
an observed revision and unique commit ID under a process-local lock, so a late
response cannot replace a newer full snapshot even after clock correction.
A full snapshot may promote a featured-only snapshot, never the reverse. The
winning sanitized pack is returned to every native registration and directory
caller. This cache does not authorize private institutions or subgroups, replay
memberships, contain credentials, or substitute for account-scoped offline
storage and authorization checks. Those separate SD-078 flows still require
implementation and verification.

### Default-off joined-room metadata grant (SD-078)

`POST /v1/rooms/joined-metadata/sync` is a separate authenticated,
`Cache-Control: no-store` metadata-only contract. It is disabled unless
`SCHOOLDAY_OFFLINE_ROOM_METADATA_ENABLED=true` is explicitly configured.
Do not enable it in production until the encrypted client integration and
independent acceptance tests are complete. It does not change the existing
online-only subgroup discovery contract or the ordinary room-list endpoint.

The client sends an exact `X-Schoolday-Expected-Account` header and
`{"known":[...opaque revisions...]}` (at most 200 unique 64-hex revisions).
The server rechecks the current authenticated session inside a transaction.
The snapshot only includes active memberships in active rooms and institutions.
A subgroup additionally requires active membership of its institution's active
parent community and must not be closed. Invited, discoverable but unjoined,
removed, closed and cross-institution inaccessible groups are excluded. The
ordered window is bounded to 200 by room ID. No member counts, roles,
permissions, invite status, academic session text, messages, previews,
credentials, device IDs or arbitrary assets are returned.

The response contains schema 1, account, opaque session-bound scope, issuedAt,
serverTime, expiresAt, order, upserts and tombstones. The projected metadata is
only room ID, name, kind, institution ID/name/kind and an approved bundled logo
key or null. HMAC-derived opaque revisions are bound to session scope and
projected fields; cached revisions from another session cannot match. A fresh
session receives replacements, not permissions from its predecessor. The
complete order is the manifest for this bounded window; tombstones echo only
obsolete submitted revisions, never an unauthorized room identifier. A changed
or unavailable room is removed before replacement.

The grant expires at the earlier of the authenticated session expiry or 75
seconds from the start of the authorization snapshot, matching the existing
subgroup stalled-refresh ceiling. A slow snapshot or backwards server clock
fails closed. The grant is authenticated by the same HTTPS session request;
the opaque scope and revisions are not bearer credentials or authorization for
API actions. Offline users cannot learn new revocations until reconnect, so
clients must use an elapsed-time bound, never extend a grant locally, discard
it on expiry, known revocation, auth failure, account/session change or logout,
and revalidate before showing it after an ambiguous clock or restart. No
offline discovery, join, permission change, posting, or historical private
content is authorized by this grant. Offline metadata navigation must be
read-only and distinguish cached information from live authorization.

Web support is separately gated by the authenticated service capability.
The Web client validates exact wire keys and the full revision manifest,
rejects stale/replayed issuance, clock jumps, extra private fields and
cross-session reuse, and conservatively measures expiry from request start.
The session-scoped IndexedDB record uses a nonextractable AES-GCM key and
authenticated record generation/instance; its key and ciphertext are removed
on expiry or retirement, and a generation CAS refuses late writes after
logout, revocation or replacement. BroadcastChannel/storage signals contain
only a change hint; the current document rereads the durable record, including
when signalling is unavailable via foreground polling. A new document cannot
display an old document's grant; it must receive fresh authenticated metadata.
This is application-level encryption at rest, not protection from a compromised
same-origin browser profile or script.

While the Web connection is lost, saved metadata appears in a separate
read-only list/details view, never in the live Room model or message composer.
Known membership removal clears the grant; expiry and account/session changes
hide it even if disconnected. Foreground reconnect revalidates; the routine foreground metadata refresh runs every 45 seconds within the 75-second grant ceiling. Background
polling is not promised, and no cached metadata is shown on an ambiguous
restart. Web synthetic tests exercise real IndexedDB, ciphertext copying,
expiry, late writes, cross-tab retirement and the actual offline UI.
Android's gated implementation uses the app-private AtomicFile/Keystore
AES-GCM storage contract with a distinct metadata key and a per-owner,
per-process grant scope. It rejects late or superseded requests, verifies
ciphertext against the immutable grant, and retires derived state on expiry,
known removal, authorization denial, account change, or activity pause.
A cold restart cannot display the prior process grant. The foreground
list and details screen has no live Room, group discovery or message actions.
It requests a bounded, strict UTF-8 grant with the expected account only
when the capability is enabled. A missing or non-integer session expiry
does not enable offline metadata. The nine synthetic JVM tests exercise
grant validation, actual AES-GCM with in-memory storage, retirement and
bounded response parsing; Android SDK and lifecycle integration tests
are still required. The iOS draft implements the same exact delta/clock
validation, distinct Keychain AES-GCM slot with complete file protection
and no backup, process/session-bound request retirement, scene-active
refresh and separate read-only metadata navigation. It does not load the
old full room-list cache or cached message history for metadata-only mode.
HTTP denials and observed membership removal retire the grant. Synthetic
XCTest cases cover the policy, encrypted cache, late responses, wrong
owners, tampering and cleanup failure; these require actual hosted iOS
SDK execution. Both native UI/SDK acceptance suites remain pending. The
feature remains off, with no production data or physical-device acceptance
claimed.

The iOS Keychain lifecycle test runs in an unsigned Debug simulator with a
synthetic simulator-only application identity. The build prepares matching XML
and DER simulated entitlements, verifies their round trip, and links them into
the main simulator executable's entitlement sections. It does not place iOS
Keychain entitlements in the macOS code signature, re-sign the host or embedded
bundles, access signing credentials or profiles, or alter device/Release builds.
The genuine Security framework Keychain lifecycle XCTest remains unchanged.

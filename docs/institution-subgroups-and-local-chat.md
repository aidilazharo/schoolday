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

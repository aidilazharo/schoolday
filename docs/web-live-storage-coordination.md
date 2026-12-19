# SD-010: live web storage and multiple tabs

Offline institution join requests are stored per API origin and authenticated
account in the existing `schoolday-live` IndexedDB, in `local_metadata`.
Read, enqueue and acknowledgement updates share IndexedDB transactions. Tabs
cannot replace a newer array with a stale localStorage copy. Web Locks avoid
duplicate delivery attempts when available; without them the same atomic writes
and idempotent server joins remain safe. The browser includes the account that
queued the join; the server compares it to the authenticated account before
database membership changes. Older/native clients do not need the optional
header. Web queues durably even on older API releases, but sends only when
service status explicitly advertises `accountBoundGroupJoin: true`. Without
that capability, queued work is retained. Normal service refresh resumes
delivery after the API upgrade; no unguarded retry is attempted. The signed-in
web page wakes an existing join retry when the browser reconnects or becomes
visible. Repeated wake events are coalesced while a poll runs. Only an online,
visible document can start a queued join; an in-flight acknowledgement may
still clear its pending item. Where supported, the optional browser
[Background Sync API](https://wicg.github.io/background-sync/spec/) can wake
the same signed-in, online and visible app scope. The service worker sends
only a fixed reconnect signal to in-scope windows. The app rereads its own
pending queue before retrying; the worker does not access credentials, data,
or any network endpoint. With no eligible app window, or when the API is
unavailable or denied, the normal launch, foreground and reconnect retry
paths still apply. There is no promise of sending while the app is closed.
A bearer-token-scoped legacy queue can be imported after successful commit.
Legacy requests stored under the same cookie-marker key for every account have
no verifiable owner and are **never replayed**. Users can select the group again.

Public catalogue writes compare the revision seen before fetch with the
current revision inside the worker's IndexedDB transaction. A stale response
does not overwrite a newer full catalogue, nor can a featured-only response
downgrade a full one; a full catalogue can always replace a featured-only
snapshot. No schema bump or demo-to-production migration is required. SD-009
remains a verified mirror of fictional demo SQLite data; IndexedDB is its
canonical fallback. Live data is neither copied into nor read from demo OPFS.

A successful visible change sends only a data-free type via BroadcastChannel
or a localStorage event. Other tabs reread their own scope. No identity,
institution ID, token, payload, or database bytes go on either signal.
When both signals are unavailable, normal polling and reads remain safe.
Profile preferences let users explicitly request browser storage persistence;
denial leaves normal offline operation intact. Local storage is not a backup.

Native Android and iOS use their own app-level queues and have no browser
tabs or browser eviction grants. They are unchanged; the server accepts
their existing request format. This task does not redesign message history,
media storage, or the post-login privacy policies.

From `apps/app` with Playwright Chromium installed:
`node scripts/check-live-storage-coordination.mjs` exercises actual
IndexedDB, fallback signals and the live workspace with a synthetic HTTPS API,
and `node scripts/check-demo-snapshot-migration.mjs` verifies the legacy
SQLite/OPFS rollback path. No production data or real accounts are used.

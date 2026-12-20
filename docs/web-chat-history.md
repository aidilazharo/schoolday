# SD-028 web private chat candidate

The web private-chat message pane renders at most 50 buffered bubbles with
older/newer controls. Older windows are anchored by message ID, not a changing
offset from the newest message. Conversation or account changes remount the
window so the old scroll selection cannot bleed between chats. When the reader
reaches the oldest buffered page, the web client can fetch the next cursor
and decrypt those authorized messages locally. The existing unpaged server
response still works, without an older-history button.

The private messaging API accepts `?page=1` and an optional signed
`before` cursor for encrypted older history. The signature is conversation
scoped and uses an existing message UUID instead of exposing the database
sequence. Only ciphertext and existing message metadata are returned.
Conversation access, accepted friendship and rate limits remain enforced; the
page SQL also checks membership. Unpaged calls retain the existing response and
200-message limit, including unchanged Android and iOS calls.

Search normalizes Unicode, matches literal terms across loaded, locally
decrypted messages, and labels the loaded-history scope. Queries and indexes
stay in component memory and are discarded on account/conversation change
or access revocation. Search does not trigger network history loading or
persist plaintext. A person can explicitly load earlier pages and search those
as well. Institution rooms use the same bounded rendering. Each older page is
re-fetched independently under current room membership and hide/deletion
checks. The browser keeps page boundaries, not bodies from other pages, drops
the visible page on failed revalidation, and remounts across accounts.
“Search entire room” explicitly sends a bounded POST search to PostgreSQL.
That search shares the history query’s membership and moderation filters;
signed cursors are scoped to both room and query. The institution search
does not touch end-to-end encrypted conversations. The disposable PostgreSQL
fixture exercises the actual HTTP route, including no-store response headers,
per-member hides, globally hidden messages, room isolation, pagination, and
membership withdrawal mid-search.

Private search stays local to the active conversation, using only messages
already authorized and decrypted into memory. Do not upload private terms,
plaintext, or an index to make server-side search possible. A broader local
search would require an independently reviewed encrypted on-device index,
account/conversation scoping, and removal on logout, revocation, or deletion;
it is not part of the room FTS route. The PostgreSQL implementation filters
with bound terms and caps page size, not total rows scanned. Production-volume
performance and any indexing strategy are separate from this synthetic check.

Offline checks:
- Web unit suite, production-mode build, and manifest game-chunk check.
- `node scripts/check-private-chat-window.mjs` from the web package with
  Playwright Chromium installed, covering the actual chat controls, older
  page loading, local search, in-flight results after an account/conversation
  switch, and room revocation. Web development and non-publishing candidate
  CI run the same fixture and a separate build-manifest assertion that the
  game module and engine are absent from the initial chat graph.
- API history fixtures and `apps/api/scripts/check-chat-history-postgres.mjs`
  with PGlite installed, using the project baseline schema to exercise the
  real PostgreSQL query shape, paging, cross-room cursor and membership checks.
- `apps/api/scripts/check-institution-history-postgres.mjs` verifies older
  room pages, search, cursor scopes, member and institution revocation, hides,
  reactions and deletions using the actual baseline and room migrations.

These are development checks, not a release or load test. Private full-text
search intentionally covers only history already loaded and decrypted in the
active view. Tests measured 50 rendered messages per page and no eager game
chunk; larger production traffic and independent native builds were not run.
The existing native unpaged API contract is unchanged.

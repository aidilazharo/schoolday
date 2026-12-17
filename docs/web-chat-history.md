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
as well. Institution rooms use the same bounded rendering and text matching
over their existing recent-message response. Their web room component resets
across accounts and drops its visible history on a denied read.

Offline checks:
- Web unit suite, production-mode build, and manifest game-chunk check.
- `node scripts/check-private-chat-window.mjs` from the web package with
  Playwright Chromium installed, covering the actual chat controls, older
  page loading, local search, account/conversation switch and revoke.
- API history fixtures and `apps/api/scripts/check-chat-history-postgres.mjs`
  with PGlite installed, using the project baseline schema to exercise the
  real PostgreSQL query shape, paging, cross-room cursor and membership checks.

Still pending: server pages beyond a room’s recent messages, room-history
moderation revalidation, performance beyond the tested 50-element render
bound, and full server integration.

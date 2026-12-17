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

Offline checks: web unit tests and production-mode build; API history cursor
and query fixtures. PostgreSQL integration and browser coverage for the paged controls
remain pending. Full-text search of E2EE messages must be limited
to authorized, locally decrypted history, without a server plaintext index.
Room history and chat rendering performance measurement are not covered yet.

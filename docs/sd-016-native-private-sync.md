# SD-016: Native incremental private chat synchronization

Android and iOS start an open private chat with the existing newest 200
encrypted-message window (`?sync=1`). The API returns a signed, account and
conversation-bound message ID anchor from that same read. Later foreground
polls use `?after=` with 50-message pages, with at most three accelerated
catch-up polls before returning to the normal three-second interval. Older
servers that ignore the snapshot hint continue returning the original
legacy window; no unsupported cursor is assumed.

Cursors are in-memory and retired on close/reopen/session retirement or
authorization loss. A malformed/non-advancing cursor is discarded; an
expired anchor causes a fresh snapshot. Manual and ordinary polls cannot
overlap for the same cursor generation, and late callbacks cannot apply
to another conversation or session. Existing local encrypted outbox
entries retain their original operation ID and ciphertext until an
authorized successful response, including after an ID conflict. A conflicting
ID is retained and skipped for the remainder of the open conversation, so
other pending entries can still sync. Reopening allows an explicit retry. Bounded
batch retry and existing nearby delivery remain in place.

Every updated private-chat client supplies the expected account on reads
and writes, especially the browser shared-cookie transport. The API rejects
a differing authenticated account even if both accounts are members of
the conversation. The message-send transaction checks the active session
again after the contact lock, before insertion and notification; a retired
session cannot post while waiting on the lock. Old clients without the
optional expected-account header remain compatible. These changes do not
enable new transport, production data access or live testing.

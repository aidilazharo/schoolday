# SD-011: encrypted outbox envelope boundaries

The private chat outbox contains the existing AES-GCM envelope encoded as
lowercase ASCII hexadecimal, not a plaintext message or a key. The minimum
size represents a nonce, authentication tag and a nonempty payload; the
maximum matches the existing 4096 UTF-8 byte message limit. The shape check is
not cryptographic authentication. The chat decryptor must still authenticate
the envelope and its existing context before displaying any plaintext.

All three clients now apply the same encoding and length check when queuing and
when reading stored records for retry. A malformed record from older storage
must not reach the send loop. Reads fail closed for the affected account and
conversation; they do not delete rows or prevent a different scope from being
read. The iOS adapter uses SQLite's exact byte count instead of truncating a
string at an embedded NUL. No provider, account, real message or production
connection is necessary to test this behavior.

The threat includes accidental plaintext writes, corrupt stored records, and
cross-account retry leakage. A device attacker with access to the running
unlocked application or the chat key is outside the protection of a format
check. Hexadecimal is encoding, not encryption. Device key lifecycle,
revocation/purge across restarts, cache encryption and recovery remain
separate SD-011 acceptance work. No new key format, cryptographic algorithm,
schema or server authorization behavior is introduced.

Web unit tests and the worker-backed disposable Chromium fixture cover
canonical encoding, rejection, persisted corrupt records and unaffected
scopes. Android JUnit and iOS XCTest cases cover the same boundary values.
The release gate remains unchanged.

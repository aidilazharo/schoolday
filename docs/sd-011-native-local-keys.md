# SD-011 native local key lifecycle
- iOS room-cache snapshots (including offline session metadata, cached institution messages and learning progress) use CryptoKit AES-GCM and a randomly generated, per-session Keychain key accessible only when the device is unlocked and never migrated to another device. The associated data binds each snapshot to its session scope and record name. Neither tokens nor raw keys are written into the snapshot files.
- iOS discards obsolete cleartext read caches when accessed and refills them from the server. The narrow exception is previously queued group-join intents for the current session: the app validates their shape and bounds, writes the encrypted replacement before removing the old file, and still sends each intent through the server’s existing authorization. If the local migration fails, the old queue is not overwritten or replayed. Signing out retires the old session scope in memory and removes its Keychain key and cache, so delayed room-cache writes cannot reopen it in that process.
- Android session tokens already used AndroidKeyStore-backed AES-GCM. Login reads now require the stored key; logout deletes the encrypted authorization token and retires its key. The next verified login creates a new key.
- This protects against reading standalone disk copies of the encrypted data. It does not protect an unlocked device against malicious code running as the app, make all caches anonymous, or implement account-wide cross-device revocation or group end-to-end encryption. The iOS media outbox and SQLite encrypted-message queue remain separate formats; Android room caches and the web persistence work need separate review before SD-011 acceptance.

## Simulator tests
The non-signing iOS CI job uses an explicit in-memory key fixture for the cache tests, not a production Keychain fallback. The suite still exercises real CryptoKit encryption, scoped Application Support files, expiry, sign-out revocation, and legacy queue migration (including unavailable-key failures). Production always uses Security.framework with device-only accessibility and does not write a plaintext replacement when a key is unavailable. A simulator unit pass is not a signed-device Keychain integration test. This fix is iOS-specific; it does not change the Web or Android cache behavior.

## Separate browser persistence check

From `apps/app`, run `node scripts/check-encrypted-outbox-storage.mjs` with
the project's Playwright Chromium. The test uses a disposable browser
profile on loopback. It puts opaque synthetic envelopes in the real worker's
IndexedDB queue, verifies the account and conversation views after a full
browser restart, and verifies that acknowledging one envelope leaves the
other accounts' and conversations' work intact after a second restart.
It never signs in or uses a live messaging service. It does not test key
management, encryption strength, real-device storage or sign-out purge.

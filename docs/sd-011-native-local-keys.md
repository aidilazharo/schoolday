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

## Android pending group joins

The Android Join button and retry loop now share a per-session AES-GCM queue.
The Android Keystore alias is separate from login, biometric and chat keys.
The encrypted file name is authenticated as associated data. The legacy JSON
file is validated and replaced on access. Failed migration or decryption
suppresses replay and blocks additions instead of replacing unreadable data.
Session reset retires only that queue and rejects late writes in this process.
Server membership authorization still applies. Legacy plaintext is not
authenticated and remains on disk until successful migration or sign-out.

SessionJoinsTest exercises the queue with real JVM AES-GCM and synthetic
storage and keys. It does not exercise Android Keystore hardware or Compose.
iOS already encrypts these intents in LiveRoomCache. Web groupJoinQueue
uses account-scoped persistence and needs a separate key lifecycle review.

## Private subject assessment results

Android formerly stored local subject scores in session-hashed SharedPreferences
without encryption. Scores now use their own per-session Keystore AES-GCM key
and atomic file under noBackupFilesDir. A valid legacy score map is encrypted
before removal; a lost key, corrupt file or failed write never falls back to
plaintext. Logout retires that key, rejects late writes and removes the legacy
score entry. The public practice questions are separate and not private scores.

Web stores only AES-GCM envelopes with non-extractable Web Crypto keys in
IndexedDB under the API/account/session-expiry scope, with the scope
authenticated as associated data. The old owner-specific score map is migrated
only on authenticated access; the older ambiguous cookie sentinel is never
claimed. Concurrent changes use revision comparison; logout writes a
session-scoped tombstone without the key or ciphertext, preventing delayed
writes from resurrecting the record. Ordinary practice remains available if
storage is denied, but the client shows that scores were not saved. The Web
Crypto key is stored in the same browser origin: this protects a raw ciphertext
copy, not a compromised browser profile, origin script or unlocked device.
The expiry value is a local scope discriminator, not a new server authorization
credential. iOS already uses the per-session encrypted LiveRoomCache and
revokes it at sign-out; its assessment-specific synthetic regression covers
that same path. This change neither persists restricted subgroup metadata
nor establishes the complete SD-011 encryption and key lifecycle acceptance.

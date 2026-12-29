# Local storage and device keys

## What the client protects

A second learner using the app on the same device must not inherit another
account's private results, messages, pending joins or media. A copied record,
missing key, altered payload, stale request or revoked session must not cause
fallback to plaintext or replay into another scope. These controls address
ordinary app access and data files separated from the key store. They cannot
defend against code executing with app or origin privileges, a compromised OS,
a full browser profile including its key database, or restoration of an entire
older device snapshot. Offline access cannot detect a remote revocation before
reconnection. Legacy plaintext has no cryptographic proof of origin.

## Inventory and lifetime

* Authentication uses the existing web session cookie, Android Keystore
  protected token and iOS Keychain. Private pairing secrets stay in memory.
  The private outbox persists the existing authenticated chat envelope and
  routing information in IndexedDB or SQLite. Acknowledgment removes that
  envelope. Restart requires renewed authorization and the conversation key.
  Never clear unsent private envelopes just because another learner signs in.
* Pending joins are encrypted separately via Web Crypto, Android Keystore or
  the iOS room cache. The reset generation or retired native scope prevents
  delayed writes from restoring a revoked queue. Joined-room snapshots have
  separate access and freshness checks. Public catalogue, logos, practice
  questions and signed public packs are content, not private results.
* New assessment results use authenticated encryption in IndexedDB, the
  Android no-backup store and the iOS room cache. Their contexts include the
  API/account/expiry tuple or the session scope and record name. Keys rotate
  on new session scopes. Logout retires the current scope. Browser expiry
  rejects access without sweeping old records. A missing key is not an
  instruction to reset storage. The server is not a backup for local scores.
* Web legacy account-v2 and Android exact token-digest results can be promoted
  only by the corresponding signed-in scope. Old cookie/token digest records
  in the browser and unverified iOS snapshots remain opaque. Android preserves
  unmatched results under separate Keystore aliases. The representation
  changes to encrypted storage before plaintext is retired. A failed
  migration keeps the source for retry. Never display or upload unassigned
  bytes. In Learn → Assessments, Remove unassigned legacy results presents a
  permanent deletion confirmation. Cancel keeps the archive. Confirm affects
  only legacy unassigned results on this device, never current results, public
  content, other active session stores or remote data.
* The iOS queued media payload and caption are separate AES-GCM records
  bound to session, room, item UUID and part. Existing protected files migrate
  when opened. The session key lives in the unlocked device-only Keychain.
  AVPlayer previews read decrypted bytes from memory. Room access loss and
  explicit cancellation remove the relevant queue. Session retirement
  makes delayed writes fail. Other clients have no equivalent durable upload
  queue. File protection remains enabled.
* Session hashes, identifiers, routing, counts, timestamps, lengths, public
  content versions, generic display preferences and non-identifying local
  game checkpoints are not hidden. Diagnostics must contain no keys, session
  tokens, scores, media, message content or real learner data.

## Regressions

Use synthetic fixtures only. The browser assessment script exercises actual
buttons, cancellation, confirmation, migration failure, reloading, expiry,
scope copying and reset during encryption. Run the encrypted outbox,
joined-room metadata, live-storage coordination and offline-practice scripts
as well. Android SessionAssessmentScoresTest uses real JVM AES-GCM and the
debug instrumentation fixture uses a unique Android Keystore alias. iOS
LiveMigrationTests uses a temporary Application Support root and injected
keys with CryptoKit. It exercises failed migration, scoped cleanup, record
substitution, disk contents and stale media writes. The simulator fixture
does not establish physical-device Keychain behavior. Release and live
acceptance remain separate.

## Recovery and scope changes

The web application checks the generation again after decryption. A switch
of the verified account retires the old generation. A subsequent confirmed
401 retires the replacement. Transient failures do neither. Restoring an
unavailable original key allows the authenticated bytes to be read again.
No escrow or reconstruction of lost keys is provided.

Android retires the exact token used for a rejected cold-start restore even
before an active session has been installed. Scores and join intents keep
one-byte no-backup retirement markers bound to the prior session digest.
A worker reopening an expired scope cannot replay legacy data or create a
new key for it. These markers carry no score, room name, token or chat key.

iOS records a protected revocation marker outside the old session folder.
A missing key with existing sealed records blocks new writes. After unlock,
a score update reads and authenticates the latest results before merging.
A denied room list retires the known room data and media without erasing
unrelated results. An authentication denial revokes the whole session.

The Android debug instrumentation uses isolated synthetic preferences and
unique key aliases to exercise the same migration, selective removal and
retirement functions used by the assessment screen. Simulator tests cover
unavailable device keys and room denial separately from logout. No test
should operate on a real account or production API.

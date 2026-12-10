# Schoolday local-first communication storage

## Product requirement
Every signed-in user can access a local offline copy of their authorized communications, including their direct conversations, joined community messages, images, videos, audio/voice notes and documents. This does not mean downloading unrelated users' private data or entire school directories of media.

## Device architecture
- Android: SQLite for indexed records and sync cursors, app-private encrypted files for media, Android Keystore for protected keys, WorkManager for constrained resumable jobs.
- iOS: SQLite for indexed records, protected app-private files, Keychain for protected keys and background URLSession where supported.
- Web: IndexedDB for records, Origin Private File System where supported (IndexedDB Blob fallback), browser quota and eviction handling. Offline web data is best effort, not a guaranteed durable archive.
- Store message IDs, conversation IDs, per-account scope, timestamps, delivery state, edit/delete versions and attachment hashes. Persist encrypted private messages; keep private message keys protected and implement a reviewed key lifecycle before claiming offline decryption.
- Store media separately from the database; verify sizes and digests, use atomic writes and resumable downloads. Never copy private media into the public gallery by default.

## Sync and data lifecycle
The API authenticates each operation and authorizes every message, room and attachment. On launch, foreground and reconnect, fetch paginated incremental history using server-issued cursors. Deduplicate by stable message ID, apply tombstones, retry queued sends and acknowledge verified local persistence. A missed page or interrupted download must be resumable. Keep server relay history and private objects for reliable delivery, multi-device recovery and moderation according to a reviewed retention policy; never delete on first download. Device-only history may be lost on uninstall or device loss; disclose this and review encrypted recovery options.

## Defaults
Text and metadata automatically synchronize. Download authorized media automatically on unmetered Wi-Fi, with user-configurable cellular policy and a storage budget. Pause when storage is low, support per-conversation controls, show progress and offer explicit delete-local-media and download actions. Respect OS background limits; do not claim uninterrupted background delivery. On account switch, logout, access revocation or remote deletion, reconcile and purge protected local data as appropriate; offline devices cannot receive revocations until reconnecting.

## Dependencies and security
Existing encrypted outbox and local schema are a foundation, not a full local inbox. Existing Spaces storage is owner-only with quarantine and scanning gates. Shared attachment authorization, scanning/moderation, video/audio upload validation and private-chat key management are prerequisites. Do not enable public uploads or bypass current security gates. No private data in logs, crash reports or marketing screenshots.

## Acceptance
Two authorized test users on actual Android and iOS devices send and receive text and permitted media, restart and open their own saved history offline, reconnect after an interrupted transfer without duplicates, verify membership enforcement and account isolation, test low storage and network settings, and verify server retention and multi-device recovery. Test web offline behavior and storage eviction independently. Track SD-050, SD-051 and SD-052 in the implementation backlog. These are pending work, not implemented features.

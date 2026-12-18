# Production messaging rollout

## Implemented scope
The PostgreSQL API accepts authenticated private one-to-one invitations and joins, checks conversation membership, stores encrypted envelopes, returns the peer account identifier only to accepted conversation members, and deduplicates message IDs. Existing clients continue to use the privately exchanged AES-GCM pairing key. This is not a Signal Protocol implementation.

Web, Android and iOS retain encrypted pending messages in the account/conversation-scoped local outbox (IndexedDB on web; SQLite on mobile). Pending messages are retried when the conversation is reopened and the cloud relay is reachable. Session tokens and pairing keys are not persisted. An offline cold start cannot authenticate or reopen a conversation without reconnecting. No plaintext messages are stored in the outbox.

Android NSD and iOS Bonjour advertise and discover an opaque HMAC-derived service name for a previously accepted private conversation. With both chats open, Nearby Wi-Fi enabled and local-network permission granted, native clients attempt encrypted TCP delivery before cloud fallback. A LAN acknowledgment confirms receipt by the peer process, not durable read receipt. The sender retains the envelope for cloud reconciliation. Browser LAN delivery, Bluetooth, LoRa, automatic secure key exchange, background delivery and durable recipient-side history are not part of this increment.

## Private web message synchronization candidate

The existing private chat gate also controls incremental sync. A web client fetches its authenticated newest page with `GET /v1/chat/:id/messages?page=1`, then polls with the returned account- and conversation-scoped `after` cursor. An incremental response has at most 50 ciphertext envelopes in order and a separate `hasMore` flag for catch-up. Empty pages retain the cursor. A rejected cursor causes a fresh authenticated snapshot; it is not a session credential. Older clients may keep using the existing snapshot and history pagination endpoints. The contact lock used by message writes also orders new cursor reads and contact-state changes; an accepted friend and a current session are required on every read.

This is a private web text increment, not a push transport or a group visibility feed. Native feed consumers, explicit conflict handling for every outgoing operation, delete/reaction/block events for groups, and device acceptance are still separate work. Do not enable messaging by changing capability flags or bypassing release gates.

## Deployment gates
1. Back up PostgreSQL. Verify existing migrations and least-privilege grants. Apply pending approved database migrations using the existing migration workflow.
2. Configure the API in production with working PostgreSQL, Brevo, the existing auth secret and approved web origins. Confirm real sign-in and OTP delivery.
3. Deploy the new API. Leave `SCHOOLDAY_MESSAGING_ENABLED=false` until a controlled adult test environment has passed the checks below.
4. To enable the feature for controlled testing, set `SCHOOLDAY_MESSAGING_ENABLED=true` and redeploy. Verify `privateSync: true` from `/v1/auth/status`. Disable the switch on failure.
5. Install corresponding Android and iOS builds. Update privacy/data-retention disclosures and obtain independent protocol and abuse-control review before a public launch.

## Acceptance checks
- Create and verify two separate adult accounts. Invite and accept with the correct contact; a third account must be unable to read or submit to the conversation.
- Send messages both directions on web and native. Duplicate a message ID with the same encrypted payload; the relay must accept it idempotently. Reject a different payload with the same ID.
- Connect Android and iOS to the same router. Pair online and open the accepted chat on both. Enable Nearby Wi-Fi and approve local-network access. Disconnect the router WAN and disable mobile data, while leaving Wi-Fi connected. Send in both directions and confirm peer receipt without the API.
- Reconnect the WAN; pending encrypted messages must synchronize without duplicate history entries. Test a restart with pending messages, reauthenticate and reopen the same chat; verify retry and account isolation.
- Test permission denied, guest Wi-Fi client isolation, discovery loss, interrupted sends, malformed frames, forged acknowledgments, replay, app backgrounding and sign-out.
- Confirm no plaintext message, session token, pairing key or NRIC appears in diagnostics, persisted outbox records or public discovery metadata.

## Remaining production release requirements
The implementation backlog tracks moderation/blocking/reporting, school and guardian authorization, independent key-exchange review, durable offline identity, multi-device synchronization, pagination, secure notifications, group chat, web peer transport, calls, games, payment verification, account deletion, data retention and physical device testing. No unfinished pilot feature should be exposed as fully production-ready by changing labels or bypassing capability gates.

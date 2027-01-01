# SD-017 — Group chat session and reconnect safety

This change keeps the existing authorized group-room text endpoint, pagination
and retry IDs. It does not enable a new transport, change message encryption,
or migrate data.

- Browser room requests carry the initiating account ID. A cookie that changes
  to another member is not authorization to replay the previous member's text,
  history, search or message actions.
- The server rechecks the exact session inside the text-operation transaction,
  after the rate-limit query. The existing account advisory lock serializes application session retirement
  and the operation without requiring UPDATE on sessions. Logout now takes
  that same lock; recovery, device revocation and revoke-others already do.
  Session validation is repeated before transaction completion. Group sends retain the
  active membership and posting checks and existing idempotent message IDs.
- Browser room reads wake immediately on foreground/focus/reconnect without
  overlapping background polls. A delayed background page or error cannot
  replace a freshly acknowledged write. No background polling while hidden.
- Older native clients without an expected-account header remain supported
  using their explicit bearer session; the server still revalidates that
  session. Native SDK runtime and stream/push integration remain separate.

Non-live tests: disposable PGlite with two synthetic accounts, another account
without membership, retries, removal, cookie substitution and retirement after
initial authentication; a real browser with synthetic endpoints verifies the
initiating account, reconnect and delayed-read behavior. No real messages,
accounts, notifications, or production services are touched.

## Restricted runtime correction

A disposable PostgreSQL-compatible fixture granted the actual messaging table and column privileges, with no UPDATE on sessions. The prior session row lock failed with SQLSTATE 42501. The corrected group and private message operations, metadata grant and logout use the existing account lock; private chat acquires it before contact/conversation locks. Group actions also retain the authorized membership row lock. No new grants or schema changes. This serializes cooperating application paths, not external administrative SQL or mixed older application versions; do not claim instantaneous revocation after an operation has completed. Hosted independent concurrency and native validations are still required before release.

### Native reconnect candidate
The Android and iOS room threads fence history requests by a per-view opaque
generation. Starting a text send or message action retires outstanding reads;
a newer read or a view/account/room retirement retires older results and
errors. Only the current successful server acknowledgement can clear the
matching retry draft. The existing authenticated server history remains the
source of truth, and no local/offline message is represented as delivered.
Native generation tests are included; actual Android and iOS SDK execution
is required before claiming native validation or completing this task.

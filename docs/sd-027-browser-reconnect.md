# SD-027: web reconnect and optional Background Sync

The signed-in web app uses its existing queues and account checks when it
starts, becomes visible, or reconnects. If a current eligible scope still
has pending group joins or encrypted messages after a retryable problem or
an offline/hidden queue write, it may register one fixed reconnect tag where
the browser supports it. It does not change permission or account handling.

The service worker handles the tag by sending a data-free signal only to
existing controlled app windows in scope. It does not open a window, read
browser queues or tokens, contact the API, or send messages. Only a current,
signed-in, visible and online app scope with retained work may react. The
existing polling and queue delivery coalesce wakes. Stale controllers,
unknown messages and old account or conversation state do not trigger new
optional work. If registration fails, ordinary foreground retry remains
available. There is no closed-app delivery guarantee.

From `apps/app`, run the web unit suite and
`node scripts/check-live-storage-coordination.mjs` with local Playwright
Chromium. The latter uses a generated browser registration and a synthetic
account/API to check a guarded wake, unsupported or denied registration, and
exactly one delivery after an acknowledgement. The worker test uses a
synthetic sync event and includes no-client and wrong-app cases. These checks
do not test actual OS scheduling, real accounts, live services or devices.

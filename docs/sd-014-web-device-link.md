# SD-014 internal web device linking
The existing SD-013 device-link route is disabled by default. The disposable
account-route factory and API factory must both explicitly opt in; this does
not turn on a production capability or install a migration. The existing
experimental SQL schema includes an opaque, non-authenticating management ID.
No real accounts or cameras are used by the internal checks.

A signed-out browser can explicitly request its own QR code for an email,
refresh or cancel it, wait for approval, then confirm sign-in. The QR payload
is versioned text containing only the short-lived challenge (not an account
email or authentication session). QR generation occurs in memory; neither
browser storage nor API logs retain the raw challenge. On a separate signed-in
browser, the Profile device-link controls allow typed/pasted code review and
explicit confirmation. Native scanning and device approvals remain SD-015.

Only the existing approving session may list or revoke its own pending
approvals and linked browser sessions. Lists return an opaque management ID,
expiry, and state, not challenge or session digests. Account and live-session
checks remain required. Redirects and external QR generation are not used.
The receiving browser redeems only its bound, approved, non-expired challenge;
the API issues the existing secure HttpOnly session cookie and clears the
short-lived browser binding. Refresh removes only the previous bound pending request; a stale cancellation cannot erase a newer binding from another tab. Capability loss invalidates pending UI results, including an asynchronous session restore, and a later response cannot silently switch the rendered account.

Internal tests: run normal API/web units, disposable PostgreSQL migrations
and the device-link regression in postgres.integration.mjs. Build the web app
with the fictional HTTPS origin used in check-device-link-ui.mjs and run that
script with local Chromium. The UI test uses two separate synthetic browser
contexts and intercepts all non-loopback traffic, including the fictional API.
Production activation remains subject to SD-012, SD-013, approved schema and
release safeguards; real-device and live-service checks are deferred.

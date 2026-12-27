# SD-081 startup and session recovery

The read-only startup check and session verification use bounded 2–30-second
exponential backoff with jitter after transient failures, then return to
one-minute checks after success. The longest transient retry tier is
24–30 seconds (jitter retained at the cap), avoiding synchronized retry
bursts during prolonged outages. Foreground and network return wake checks
without overlapping same-client polling. The Web skips hidden or offline
session requests; Android uses a conflated lifecycle/network wake and a
fallback connectivity recheck; iOS cancels its foreground task when the path
changes and preserves the existing unexpired locally authenticated snapshot
and its expiry boundary without HTTP.

A 403 does not confirm session revocation. Native responses must match the
requested token, current account (if known), and future expiry; invalid
responses are retryable, not authorization. A temporarily unavailable
keystore/keychain or invalid envelope is not proof of a missing saved token;
the encrypted storage is left untouched until explicit account reset or
confirmed revocation. Existing login, logout, privacy, encryption and
production readiness gates are unchanged. Android still does not install an
unverified session from storage or assume offline group membership.

The existing browser storage checks also run the synthetic startup recovery
fixture: offline cold launch, hidden quiet, 503/403, malformed successful
response, active recovery and confirmed 401. Native unit tests cover the
retry intervals, response identity and saved credential read classification.
Live service testing and physical-device acceptance are not required to run
those tests. Whole-task completion still requires authorized joined-group
cache behavior and exact hosted native CI.

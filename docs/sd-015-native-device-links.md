# Native browser device-link controls (SD-015)

Android and iOS expose Device linking in the signed-in Profile only when the
existing service status reports `deviceLink: true`. This does not enable
the API, install schema, change the approved account population, or create
any new authentication or release gate.

The scanner recognizes only `schoolday-device-link:v1:` followed by exactly
64 lower-case hexadecimal characters. The private-chat pairing format is
not accepted. Android delegates camera/image selection to the system and
decodes only a bounded bitmap; iOS requests camera access only on the scan
button and uses the native QR scanner with a code-entry fallback. Scanning
does not approve a browser. The user must review the displayed signed-in
account and explicitly confirm that the receiving browser is their own.
The code is kept in transient view state, masked in the manual entry field,
not persisted, and never printed. The existing app authentication/app lock
applies to the Profile as before.

Both clients recheck the service capability before mutation and use the
original session's bearer and expected-account header. List/revoke operate
on the server's opaque management IDs, not session or challenge values.
Only the approving session can manage its own pending approvals and linked
browsers. No browser session is created on the approving phone; receiving
browser redemption remains subject to the backend's bound cookie and
one-time, expiring challenge. The UI does not claim approval or revocation
before the server acknowledges it.

The Profile UI is scoped to exact account and token. On disposal, capability
loss or background interruption, stale asynchronous responses are ignored;
a system Android picker may stop the activity, so its in-memory request
ticket survives only the explicitly pending picker callback. The iOS
scanner cancels its permission task and scanner on background/disposal.
A failed device list refresh removes stale device management rows without
claiming an unconfirmed server mutation.

Internal verification: Android unit tests generate a synthetic QR with ZXing
and run the same bounded pixel decoder as the real scanner; iOS unit tests
exercise strict payload validation. Source contracts in
`scripts/test-native-device-links.py` check the Profile/backend wiring and
scope guards. The disposable PostgreSQL device-link integration test uses
fictional identity and exact native bearer/expected-account headers to
verify approval, targeted revoke, mismatch rejection and safe browser
redeem. Actual camera permission dialogs, physical-device interaction and
real service acceptance are separate deferred checks.

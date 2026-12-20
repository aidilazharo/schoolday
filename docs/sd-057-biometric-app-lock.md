# SD-057: Native biometric app lock

Profile → Privacy & account offers app lock only on devices with eligible
biometrics. It starts off. Enabling and disabling require a fresh OS biometric
prompt. A restored opted-in session starts locked; returning from the
background relocks it. A prompt result cannot unlock a different session or a
session that left the foreground while the result was pending. Android also
uses a secure window while app lock is enabled; iOS covers the workspace when
the scene is inactive. These are app UI protections, not changes to server
authorization or encryption of saved messages.

- Android 11+ uses strong device biometrics and a per-session AndroidKeyStore
  key requiring biometric authentication for each use. Enrollment changes
  invalidate the key. An opted-in lock does not generate a substitute key.
- iOS uses Face ID or Touch ID through LocalAuthentication. The check compares
  a hash of the OS's opaque enrollment state from the successful enable prompt.
  A change (which can also happen after an OS upgrade) or missing proof keeps
  the workspace locked. Schoolday never reads or stores biometric templates.
- An unavailable or invalidated biometric does not unlock the current session.
  Sign out on this device, then use the existing verified email sign-in and
  opt in again if desired. This recovery path clears the local sign-in; it
  does not revoke other devices. Biometric preferences and proof are not
  sent to the API. They are scoped to the current session, not directly to
  an account identifier or email address.
- This does not protect against a compromised app process or OS. It does not
  claim to cover notification previews, widgets or other system surfaces.

Automated Kotlin and Swift state tests cover opt-out, cold-start lock,
cancellation, one-shot challenge completion, backgrounding, account changes
and logout. Tests do not exercise actual hardware. Web/API passkeys belong to
SD-012 and are not replaced by a browser-only lock or by a local biometric
approval. Existing web email sign-in remains unchanged.

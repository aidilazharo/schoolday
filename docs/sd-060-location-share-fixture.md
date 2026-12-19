# SD-060: internal one-time location preview

This standalone web fixture uses fixed fictional districts, places, and
recipients. Approximate is the default and its simulated request contains a
district, not the exact fixture place. Selecting exact sharing is a separate
action. Changing recipient, place, or precision clears confirmation.
Submitting consumes that confirmation and shows an acknowledgement only when
the injected callback confirms the same request, recipient and preview.
Cancel clears confirmation and ignores an acknowledgement from the canceled
request, even when another preview is awaiting a response.

From `apps/app`, run `node scripts/check-location-share-preview.mjs` with local
Playwright Chromium, or set `SCHOOLDAY_TEST_CHROMIUM` to a Chromium executable.
The fixture blocks external requests and checks that the browser location and
contacts APIs are not consulted. There is no map, permission prompt,
background tracking, persistent data, transport, real consent, or device
test. SD-004, SD-005 and SD-053 remain unverified prerequisites.

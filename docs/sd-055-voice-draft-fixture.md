# SD-055: internal voice draft preview

This web-only fixture demonstrates recording, explicit playback and discard with
a generated oscillator stream or recorder double. It is not imported by the
Schoolday app. It does not request microphone access, retain a recording beyond
the preview, upload data, or send a message.

From `apps/app`, run `node scripts/check-voice-draft-preview.mjs` with local
Playwright Chromium available. To use an existing Chromium binary, set
`SCHOOLDAY_TEST_CHROMIUM`. The loopback runner blocks external requests and WebSockets.
It checks actual generated audio playback plus deterministic duration, size,
empty-data, error and late-event cases. Playback URLs are revoked on discard,
replacement, or unmount. The preview applies its byte limit as chunks arrive and
collects the final chunk before completing, as described in the
[W3C MediaStream Recording draft](https://www.w3.org/TR/mediastream-recording/).

This does not verify actual permission prompts, native recording or playback,
authorized encrypted attachment transport, or the pending prerequisites SD-019
and SD-053.

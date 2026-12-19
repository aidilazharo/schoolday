# SD-056: internal web attachment picker checks

From `apps/app`, run `node scripts/check-chat-attachment-picker.mjs` with local
Playwright Chromium available. Set `SCHOOLDAY_TEST_CHROMIUM` to use an existing
Chromium executable. The fixture renders the real `ChatComposerControls` without
starting Schoolday, blocks external requests, and generates a PNG and a PDF
in memory. It does not open the camera, read a file library, or connect to chat.

The fixture checks that selection alone never sends, an empty or rejected
replacement leaves the accepted preview intact, and changing, discarding, or
unmounting a preview revokes its object URL. Without a delivery callback, there
is no send button. With an injected promise, a rejected send leaves the same
selection available to retry, and success appears only after a mock
acknowledgement. These are composer checks, not OS picker or attachment
authorization tests.

Native source review found a separate issue in the iOS room document importer:
it clears the current preview before validating and reading the replacement. A
late validation or read failure can therefore remove an existing attachment
while leaving its label. Check and fix that behavior in an iOS test environment.
No native code, transport or scanning behavior was changed.

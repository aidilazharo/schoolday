# Schoolday local WebAuthn fixture

This package is for internal compatibility tests, not the API server or
Schoolday sign-in. The API container and web app do not import it.

From the repository root, with Node 22 or 24 and the existing web fixture
dependencies:

    npm ci --prefix apps/api/experimental/webauthn-fixture --ignore-scripts
    node --test apps/api/experimental/webauthn-fixture/ceremony.test.mjs
    (cd apps/app && node scripts/check-local-passkeys.mjs)

Set SCHOOLDAY_CHROMIUM_EXECUTABLE if using an existing local Chromium executable.
Node uses [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server)
to generate options and verify responses, with a server-held challenge, exact
localhost origin, exact RP ID and required user verification. Chromium uses an
ephemeral test authenticator. The fixture has no sign-in endpoints, persistent
credentials or Schoolday session.

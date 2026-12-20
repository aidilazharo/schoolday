# SD-029 offline shell validation

This fixture uses a local build and a fresh browser context. It never signs
into an account or calls a Schoolday service. It checks the installed service
worker, offline reload, keyboard access from the quiz to sign-in, accessible
sign-in heading and focusable email label, and shell-only cache contents.
A synthetic private response is fetched online and must be unavailable
offline. After site data loss the fixture waits for both the activated worker
and actual shell-cache population, and repeats offline keyboard and cache
checks after reinstall. It is a browser-specific
test harness change; no Android or iOS native app behavior changed.

From `apps/app`, using Node 22 or 24:

```sh
npm install --no-package-lock
npm install --no-save --package-lock=false playwright@1.56.1
npx playwright install chromium firefox webkit
npm run build:production
SCHOOLDAY_OFFLINE_ENGINES=chromium,firefox,webkit node scripts/check-offline-shell.mjs
npm run build
SCHOOLDAY_WEB_PATH=/schoolday/ SCHOOLDAY_OFFLINE_ENGINES=chromium,firefox,webkit node scripts/check-offline-shell.mjs
```

Add `edge` to the engine list if Microsoft Edge is installed. Set
`SCHOOLDAY_EDGE_BINARY` only if it is installed at a nonstandard path.
Use `SCHOOLDAY_OFFLINE_CHROMIUM_BINARY` for a preinstalled Chromium test
binary instead of Playwright's bundled Chromium.
For Chromium-based browsers the test switches the browser context offline;
for other engines it cuts access to the local origin through a proxy and
prevents HTTP caching. The worker's Cache Storage remains available.

## Automated browser evidence (2026-12-18)

| Browser | Root build | Pages build |
| --- | --- | --- |
| Headless Chromium 149 (Linux) | Pass | Pass |
| Playwright Firefox 142 (Linux) | Pass | Pass |
| Playwright WebKit 26 (Linux WPE) | Pass | Pass |
| Microsoft Edge | Not run | Not run |

The independent Offline browser verification workflow runs Playwright's
Chromium, Firefox and WebKit engines for both hosting scopes. It does not
deploy the site or affect publication approval.

Linux engine coverage does not establish branded Chrome or Edge, desktop
Safari or iOS PWA acceptance. The
accessibility tree and keyboard assertions do not substitute for a screen
reader. The test clears browser storage and then reinstalls the shell online;
it does not claim to recover deleted chat data or verify the SD-016 outbox and
incremental sync. Keep SD-029 partial until its remaining acceptance is verified.

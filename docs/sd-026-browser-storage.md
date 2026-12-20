# SD-026: browser storage and cache controls

In **Profile → Privacy & account → Browser storage**, quota and usage are
advisory estimates for this site in the browser. They do not measure the
current account, total device storage, or the space that clearing cached
files will free. Each estimate and persistence read has its own deadline.
The measurements are not sent to the API.

**Refresh browser storage** only checks status. **Keep offline data on this
browser** explicitly requests persistence. A denied request does not stop
best-effort storage, and a grant does not prevent manual clearing through
the browser.

## Clear cached app files

Select **Clear cached app files**, review the warning, then choose **Confirm
clear cached app files**. Only Schoolday's regenerable public shell cache
versions for the current app path are removed. Other apps' caches, offline
drafts, pending messages and group requests, and settings are not removed.
This does not clear browsing history, sign out accounts, or change
persistence. Reconnect and reload before relying on offline access.

The existing service worker can restore the public files after a successful
online navigation. It rebuilds from the static root and precache manifest,
not from an account navigation response, and ties both to its build. It
writes the shell into the cache after the required assets are present, so
an older worker will not mark a different build ready. If a browser or
network does not permit rebuilding, stay online and try again after the
correct build is available.

Run the web unit suite and `node scripts/check-live-storage-coordination.mjs`
from `apps/app` for the actual Profile flow with synthetic sessions,
pending records, and local CacheStorage. Run
`node scripts/check-offline-shell.mjs` against a local production-mode build
for service-worker restore and offline reload. See the script for the
`/schoolday/` base option. These are internal checks, not production device
or browser-matrix acceptance. SD-011 remains an explicit prerequisite for
full tracker acceptance; the purge does not touch encrypted local storage.

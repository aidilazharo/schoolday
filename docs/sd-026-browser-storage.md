# SD-026: browser storage estimate and persistence control

Profile → Privacy & account uses the browser’s [Storage Standard](https://storage.spec.whatwg.org/) to report approximate site-origin usage and quota. The values are not measurement of the viewer’s account data, total device storage, or removable bytes. Usage and quota are independent estimates and can be unavailable. The estimate and the persistence read have separate two-second deadlines; a stalled read does not hide a result already reported by the other browser API. The profile never sends these measurements to the API.

Opening Profile and **Refresh browser storage** only inspect browser status. **Keep offline data on this browser** explicitly requests persistence, without changing account data. Granted, denied, failed and unavailable requests are distinct. A grant does not prevent manual clearing in browser settings. This web-only control uses browser APIs that do not apply to the native Settings screens.

From `apps/app`, generate logos with `npm run generate:logos`, then use Playwright Chromium to run `node scripts/check-live-storage-coordination.mjs`. The fixture uses the actual Profile, fakes the browser estimates and persistence calls, and checks grant, denial, thrown errors and missing APIs. No real storage permission is requested. The unit suite also checks independent failures and proves a read does not call the request method.

This increment adds no app deletion or purge and does not alter retention or pending records. Secure preservation of unsent work and account separation must be independently verified before adding purge or accepting all of SD-026; SD-009, SD-010 and SD-011 remain explicit dependencies.

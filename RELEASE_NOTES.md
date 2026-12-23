# Release notes

Repository: `aidilazharo/schoolday`

Generated from Git ancestry. Published means a GitHub release exists; tagged or draft is not proof of deployment.
Schoolday platform markers are listed separately and do not imply store approval.

Tracked source commits: **1021**. Release groups: **129**.

## Unreleased

### Updates

- Record independently validated SD-080 implementation
- Run SD-001 account recovery UI regression in non-live web CI
- Record SD-001 non-live development and regression evidence
- Record evidence-backed non-live development completion for five tasks
- Record SD-100 non-live development completion
- Require exact-main CI before existing automatic Schoolday releases

## schoolday-published/android/v0.0.451/889166099250fcc735d550091042b17efd735339 / schoolday-published/ios/v0.0.448/889166099250fcc735d550091042b17efd735339 / schoolday-published/web/v0.0.473/889166099250fcc735d550091042b17efd735339 / v0.0.473

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/889166099250fcc735d550091042b17efd735339)

Platform publishing markers: android, ios, web

### Updates

- Align registration email order and institution labels across clients [skip ci]
- Permit exact SD-101 iOS Live Activity candidate scope

## schoolday-published/android/v0.0.450/da7ca55766fbb2e8af417a93f52680bda72086a1 / schoolday-published/ios/v0.0.447/da7ca55766fbb2e8af417a93f52680bda72086a1

Status: **tagged** · 16 commits · [Source](https://github.com/aidilazharo/schoolday/commit/da7ca55766fbb2e8af417a93f52680bda72086a1)

Platform publishing markers: android, ios

### Fixes

- Schoolday: verify basic profile copy and recover demo database startup
- Fix Google Play review mode diagnostics and safe retry

### Updates

- Replace fixed automation task IDs with tracker-based eligibility
- Automatically schedule Schoolday work without task opt-in
- Schedule unfinished Schoolday tasks across legacy statuses
- Validate AI candidates from main without remote branches
- Merge remote-tracking branch 'refs/remotes/origin/main' into codex-validation/sd006-sd008-next-20261218
- Merge pull request #283 from aidilazharo/codex-validation/sd006-sd008-next-20261218
- Report mobile release failures without opening GitHub issues

### Features

- Enable tracker-wide Schoolday assessment and platform-sliced development
- Add per-task execution metadata fields to implementation backlog
- Enable approved automatic Google Play listing review
- Add model commit and task context fields to backlog

## schoolday-published/ios/v0.0.446/aa4d6879ac75256d1ddec5fc1dd946c6eb356eae

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/aa4d6879ac75256d1ddec5fc1dd946c6eb356eae)

Platform publishing markers: ios

### Fixes

- fix: allocate fresh iOS builds and correct Play review parameters

## schoolday-published/web/v0.0.472/7374c649a26dc38b9595e0791ca754211be05d6d / v0.0.472

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7374c649a26dc38b9595e0791ca754211be05d6d)

Platform publishing markers: web

### Updates

- Complete browser reconnect with optional sync signals
- Complete local browser calling diagnostics

## schoolday-published/web/v0.0.471/00a6d350a94a8d6d725121a540c51893a1d6afa3 / v0.0.471

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/00a6d350a94a8d6d725121a540c51893a1d6afa3)

Platform publishing markers: web

### Updates

- Complete safe browser shell cache clearing

## schoolday-published/web/v0.0.470/cd05b3b5a513a9ac0b2c41ba50d1f0f78984a240 / v0.0.470

Status: **published** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/cd05b3b5a513a9ac0b2c41ba50d1f0f78984a240)

Platform publishing markers: web

### Updates

- Prototype guardian decisions without spending points
- Prototype one-time sharing of fictional places
- Prototype alias-only institution rankings

### Features

- Add a deterministic offline block challenge fixture

## schoolday-published/web/v0.0.469/dda6bab5138f169ff182e0fa36840e12288baeb4

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/dda6bab5138f169ff182e0fa36840e12288baeb4)

Platform publishing markers: web

### Updates

- Prototype local voice drafts with generated audio
- Exercise local chat attachment selection and retry

## schoolday-published/web/v0.0.468/540656b19b8a5fd10613f604c75929a8f3b846aa

Status: **tagged** · 5 commits · [Source](https://github.com/aidilazharo/schoolday/commit/540656b19b8a5fd10613f604c75929a8f3b846aa)

Platform publishing markers: web

### Features

- Add text-only practice to the standalone campus demo

### Updates

- Verify queued institution joins on browser reconnect
- Test independent guardian consent and exact relationship expiry
- Prove atomic optional redemption in a disposable database
- Prototype class-activity guardian consent with fictional data

## schoolday-published/web/v0.0.467/cbd80fc5ea09b273d7d3367323bdb3ebfa653a8a

Status: **tagged** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/cbd80fc5ea09b273d7d3367323bdb3ebfa653a8a)

Platform publishing markers: web

### Updates

- Exercise standard browser passkeys in a local fixture
- Confirm saved poll creation retries after the deadline
- Retry unconfirmed polls and report microphone permission separately
- Verify synthetic passkeys with an isolated server fixture
- Return the games demo to local play when eligibility ends
- Test worker-backed outbox persistence across browser restarts
- Expand the opt-in native pilot source audit

## schoolday-published/web/v0.0.466/29d262c6db17ad8b109d917992037a7652499040

Status: **tagged** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/29d262c6db17ad8b109d917992037a7652499040)

Platform publishing markers: web

### Updates

- Cover independent school roles and improve event draft time defaults
- Export web event drafts as local calendar files
- Describe collision-safe directions in offline campus practice

### Features

- Add local avatar presets to the offline World fixture

## schoolday-published/web/v0.0.465/9103cc7e326311982d76a43f9391049af9588d6a

Status: **tagged** · 26 commits · [Source](https://github.com/aidilazharo/schoolday/commit/9103cc7e326311982d76a43f9391049af9588d6a)

Platform publishing markers: web

### Updates

- Share the activity points ledger across wallets and rankings
- Show ranking outages and expire stale snapshots
- Keep support retries bound to the original request content
- Retry the web startup service check promptly after outages
- Require a confirmed quiz score before updating activity points
- Reconcile legacy wallet order status against recorded ledger entries
- Keep older poll reads from overwriting a confirmed vote
- Keep event draft times exact across local clock changes
- Ignore pending browser notification setup after sign-out
- Preserve acknowledged group messages across delayed refreshes
- Hide private profile copies before navigation caches the page
- Bound stalled browser storage status checks
- Preserve confirmed contact preferences when refreshing the list
- Verify independent teaching and student roles across institutions
- Reset catalogue freshness after device clock corrections
- Stop local call media before requesting a remote hangup
- Scope local practice results to the signed-in account
- Keep rankings in the active signed-in view only
- Expire private document download links in the web room
- Keep World benchmarks independent of optional battery readings
- Bound Android push authentication and leave retries to the queue
- Record owner-closed items separately from verified completion
- Bound the QR scanner camera request wait
- Plan internal task development with deferred verification
- Refresh private chat on reconnect and validate poll deadlines

### Fixes

- Recover the institution group list without repeating a saved action

## schoolday-published/android/v0.0.449/f77a14aefa61e6e45f1527eb9f04379db799d78d / schoolday-published/web/v0.0.464/f77a14aefa61e6e45f1527eb9f04379db799d78d

Status: **tagged** · 13 commits · [Source](https://github.com/aidilazharo/schoolday/commit/f77a14aefa61e6e45f1527eb9f04379db799d78d)

Platform publishing markers: android, web

### Updates

- Let web group search retry its first directory download
- Verify conversation membership in the synthetic migration fixture
- Enforce authenticated expiry for the offline quiz cache candidate
- Distinguish web checkout availability from purchase authorization
- Verify recovery preserves existing sessions when replacement fails
- Show browser camera permission without requesting access
- Enlarge accessible iOS chat search controls
- Make Android chat search controls accessible
- Build expiring signed quiz manifests for local integration fixtures
- Check legacy credit and reversal amounts in reconciliation fixtures
- Keep delayed World benchmark results tied to their run
- Clear temporary purchase wallet errors after a successful refresh
- Refresh pinned class notices when the tab becomes visible

## schoolday-published/web/v0.0.463/24ce56fc75514916a1ff624c85223169bf22b29e

Status: **tagged** · 12 commits · [Source](https://github.com/aidilazharo/schoolday/commit/24ce56fc75514916a1ff624c85223169bf22b29e)

Platform publishing markers: web

### Updates

- Release the QR camera when frame detection stalls
- Retain the saved school in web ranking settings
- Move keyboard focus to restart when World practice finishes
- Check legacy SQLite fixture rows for missing primary keys
- Only select supported platforms for automatic backlog work
- Read current browser notification permission after the prompt
- Discard delayed web checkout redirects after leaving the wallet
- Ignore old ranking details after profile navigation
- Accept formatted six-digit codes in web authentication
- Apply variant checks to Android pilot package manifests
- Cover iOS Live Activity packaging with synthetic signing fixtures
- Support holding touch directions in offline World practice

## schoolday-published/android/v0.0.448/b4fa6208775467e590d41d17fb25f17dc97897e9 / schoolday-published/web/v0.0.462/b4fa6208775467e590d41d17fb25f17dc97897e9

Status: **tagged** · 40 commits · [Source](https://github.com/aidilazharo/schoolday/commit/b4fa6208775467e590d41d17fb25f17dc97897e9)

Platform publishing markers: android, web

### Updates

- Wire staged World assets into the Android debug preview
- Build a self-contained World fixture for iOS preview testing
- Deduplicate imported MRSM catalogue aliases by name and state
- Test same-count drift in database reconciliation
- Refresh notification settings on browser permission changes
- Explain prerequisites and downstream work for a single backlog task
- Store verified offline quiz checkpoints atomically in browser fixtures
- Verify generated message cursors after synthetic data reconciliation
- Stop the pairing camera when its browser context is hidden
- Coalesce web session rechecks on focus and reconnect
- Re-verify exact signed quiz versions on offline cache reads
- Offer a local game fallback and retry when World graphics fail
- Verify offline institution search across Chromium restarts
- Explain excluded prerequisite chains in the backlog plan
- Verify concurrent game points settlement against PostgreSQL
- Keep imported UIAM catalogue entries searchable without a fallback duplicate
- Revalidate web sessions restored from browser history
- Test concurrent receipt replay and refund persistence in PostgreSQL
- Keep keyboard focus through World practice transitions
- Refresh notification onboarding when browser permission changes
- Validate institution snapshot dates and preserve string IDs
- Rehearse migration rollback and retry in disposable PostgreSQL
- Explain automatic runner eligibility in backlog task reports
- Check native and web navigation labels for source parity
- Keep World progress when recovering from WebGL context loss
- Verify web checkout authorization boundaries in PostgreSQL
- Refresh displayed profile fields during web session validation
- Keep selected registration institutions in capped search results
- Release stalled web QR camera previews and allow retry
- Validate shared backlog dependencies without traversing each path
- Check synthetic account content in database reconciliation
- Verify profile photo chooser permission and cancellation in Chromium
- Check wallet ownership independently in database reconciliation fixtures
- Reconcile imported school aliases against featured school references
- Leave the active game running when its tab is selected again
- Validate web recovery addresses before requesting a code

### Features

- Add an opt-out for the web World lab without changing local games
- Add an internal manifest check for debug-only World preview wiring
- Add an internal Android manifest check for broad media access

### Fixes

- Recover web QR scanning when camera access ends

## schoolday-published/web/v0.0.461/73316d9e4ccfb52355ab3c77a06d4d1dba0285ab / v0.0.461

Status: **published** · 8 commits · [Source](https://github.com/aidilazharo/schoolday/commit/73316d9e4ccfb52355ab3c77a06d4d1dba0285ab)

Platform publishing markers: web

### Updates

- SD-029: Start - Cover cache audit timeout and late controller replacement.
- SD-029: In Progress
- SD-001: Start - Verify account recovery against delayed old-session responses.
- SD-024: Start - Add an internal check for extracted iOS entitlements.
- SD-024: In Progress
- SD-001: In Progress
- Test World package touch and checkpoint persistence
- Stage offline World assets for internal mobile tests

## schoolday-published/web/v0.0.460/fb11cdb084d398da426f0b49c785a59b591a8d13 / v0.0.460

Status: **published** · 9 commits · [Source](https://github.com/aidilazharo/schoolday/commit/fb11cdb084d398da426f0b49c785a59b591a8d13)

Platform publishing markers: web

### Documentation

- docs(backlog): record pending offline join preservation test [skip ci]

### Updates

- SD-024: Start - Expand internal native pilot scope regression checks.
- SD-024: In Progress
- SD-029: Start - Isolate the offline browser cache audit on a dedicated reply channel.
- SD-029: In Progress
- SD-090: Start - Extract an internal standalone World package builder.
- SD-090: In Progress
- SD-001: Start - Protect the current web account from stale restoration results.
- SD-001: In Progress

## schoolday-published/web/v0.0.459/74498a5645196306030b4b7487fb3cf52fc36bbc

Status: **tagged** · 6 commits · [Source](https://github.com/aidilazharo/schoolday/commit/74498a5645196306030b4b7487fb3cf52fc36bbc)

Platform publishing markers: web

### Documentation

- docs(backlog): track group chat heading accessibility [skip ci]
- docs(backlog): record exact chat accessibility CI results [skip ci]
- docs(backlog): record notification lifecycle coverage for SD-025 [skip ci]

### Build, testing and maintenance

- test(notifications): cover opt-out, device handoff and logout in PostgreSQL
- test(web): guard queued joins through browser storage settings

### Fixes

- fix(notifications): stop retrying malformed saved Web Push subscriptions

## schoolday-published/android/v0.0.447/2118d272e31b0348cb68c85d4cccdf1a059ab8aa / schoolday-published/web/v0.0.458/2118d272e31b0348cb68c85d4cccdf1a059ab8aa

Status: **tagged** · 11 commits · [Source](https://github.com/aidilazharo/schoolday/commit/2118d272e31b0348cb68c85d4cccdf1a059ab8aa)

Platform publishing markers: android, web

### Documentation

- docs(backlog): record signed quiz restart verification [skip ci]
- docs(backlog): record hosted signed quiz checkpoint pass [skip ci]
- docs(backlog): record Live Activity simulator checks [skip ci]
- docs(backlog): record disposable database cleanup checks [skip ci]
- docs(backlog): record PostgreSQL shutdown race regression [skip ci]
- docs(backlog): record passing SD-002 backup restore CI [skip ci]

### Fixes

- fix(ios): hide outdated Live Activity progress
- docs(backlog): record iOS stale activity display fix [skip ci]
- fix(accessibility): wrap long institution chat titles across platforms

### Build, testing and maintenance

- test(db): reliably remove disposable backup fixtures with lingering clients
- test(db): wait for fixture pools to disconnect before forced cleanup

## schoolday-published/web/v0.0.457/9059a528d5e4ed51e527f9d5d829df52c6afb10c

Status: **tagged** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/9059a528d5e4ed51e527f9d5d829df52c6afb10c)

Platform publishing markers: web

### Documentation

- docs(backlog): record World package and hosted offline results [skip ci]
- docs(backlog): record full hosted offline browser pass [skip ci]

### Build, testing and maintenance

- test(quiz): verify signed offline checkpoint across Chromium restart

## schoolday-published/web/v0.0.456/cf24d6151712d1e43ec95d5c7d36505b87dc8bda

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/cf24d6151712d1e43ec95d5c7d36505b87dc8bda)

Platform publishing markers: web

### Documentation

- docs(backlog): record worker message verification [skip ci]

### Build, testing and maintenance

- test(world): verify a standalone local asset package

## schoolday-published/web/v0.0.455/19bc9a9834e95f16f23d2a21b2d4c6a7db266bb7

Status: **tagged** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/19bc9a9834e95f16f23d2a21b2d4c6a7db266bb7)

Platform publishing markers: web

### Documentation

- docs(backlog): record offline startup and World checkpoint checks [skip ci]
- docs(backlog): record hosted offline audit results [skip ci]

### Build, testing and maintenance

- test(web): audit offline cache via verified service-worker messages

## schoolday-published/web/v0.0.454/30169f38325a2a4aeddef9006cd03dfd5c075508

Status: **tagged** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/30169f38325a2a4aeddef9006cd03dfd5c075508)

Platform publishing markers: web

### Documentation

- docs(backlog): record offline worker audit verification [skip ci]
- docs(backlog): record SD-029 hosted WebKit startup failure [skip ci]

### Build, testing and maintenance

- test(web): isolate offline app startup from shell navigation

## schoolday-published/web/v0.0.453/c02c94e6259045b520f87fee19b4cdd1022a1764

Status: **tagged** · 5 commits · [Source](https://github.com/aidilazharo/schoolday/commit/c02c94e6259045b520f87fee19b4cdd1022a1764)

Platform publishing markers: web

### Documentation

- docs(backlog): record World benchmark regression coverage [skip ci]
- docs(backlog): record exact World web development CI [skip ci]
- docs(backlog): record planner filter and scheduler verification [skip ci]

### Fixes

- fix(backlog): reject ambiguous and ignored planner filters

### Build, testing and maintenance

- test(web): separate offline navigation from worker cache auditing

## schoolday-published/web/v0.0.452/12157db6017c28bedb65cd65c70dac676a97ce5c

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/12157db6017c28bedb65cd65c70dac676a97ce5c)

Platform publishing markers: web

### Documentation

- docs(backlog): record exact-ID crest CI results [skip ci]

### Fixes

- fix(world): prevent starting a benchmark across hidden rendering

## schoolday-published/android/v0.0.446/211ab2bef0a8e88c6de9ff8aa4589dd5b6501c19 / schoolday-published/web/v0.0.451/211ab2bef0a8e88c6de9ff8aa4589dd5b6501c19 / v0.0.451

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/211ab2bef0a8e88c6de9ff8aa4589dd5b6501c19)

Platform publishing markers: android, web

### Documentation

- docs(backlog): record camera and offline CI verification [skip ci]

### Fixes

- fix(institutions): bind joined-chat crests to exact institution IDs

## schoolday-published/web/v0.0.450/53c5ea0d1fd1d9d7f4b0466a69eb27ec0ecd61c8 / v0.0.450

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/53c5ea0d1fd1d9d7f4b0466a69eb27ec0ecd61c8)

Platform publishing markers: web

### Fixes

- fix(ios): handle camera permission in Schoolday chat

### Build, testing and maintenance

- test(web): audit the offline cache through the active worker

## schoolday-published/android/v0.0.445/0e26dbd7dd6ac6202d9f2037e307b988a43425f1 / schoolday-published/web/v0.0.449/0e26dbd7dd6ac6202d9f2037e307b988a43425f1 / v0.0.449

Status: **published** · 8 commits · [Source](https://github.com/aidilazharo/schoolday/commit/0e26dbd7dd6ac6202d9f2037e307b988a43425f1)

Platform publishing markers: android, web

### Documentation

- docs(backlog): record passing native lint and browser checks [skip ci]
- docs(backlog): record passing iOS notification permission CI [skip ci]
- docs(backlog): record verified Android pilot APKs [skip ci]

### Fixes

- fix(ios): request notification permission only from Settings
- fix(ios): ignore stale Schoolday session validation replies
- fix: adapt Schoolday rankings to larger text

### Build, testing and maintenance

- test(android): audit packaged pilot launch and device-control scope
- test(android): verify unsigned release APK pilot scope

## schoolday-published/web/v0.0.448/7c80d7b6b9e6168a605a71adf45b52c429d3f4c1

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7c80d7b6b9e6168a605a71adf45b52c429d3f4c1)

Platform publishing markers: web

### Updates

- Verify offline shell cache in the active test worker

## schoolday-published/android/v0.0.444/5dd5ad8012581e3107c868ec6d33551e47b5d38b

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/5dd5ad8012581e3107c868ec6d33551e47b5d38b)

Platform publishing markers: android

### Updates

- Harden Schoolday Android session and permission handling and check release lint

## schoolday-published/web/v0.0.447/1bc23c6c50dee297f41e9d11b2cafb0c687c7772 / v0.0.447

Status: **published** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/1bc23c6c50dee297f41e9d11b2cafb0c687c7772)

Platform publishing markers: web

### Updates

- Record verified offline-browser and biometric build checks [skip ci]
- Report which related Schoolday tasks each prerequisite unlocks
- Improve Schoolday institution displays and offline World checkpoint persistence

## schoolday-published/web/v0.0.446/ee0516a80e3d097910e827e69256ad9a7aa57933

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/ee0516a80e3d097910e827e69256ad9a7aa57933)

Platform publishing markers: web

### Updates

- Wait for exact offline shell cache visibility after navigation

## schoolday-published/web/v0.0.445/7af9788249e00d9f5d45be2b2e0c740c7ab6601e

Status: **tagged** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7af9788249e00d9f5d45be2b2e0c740c7ab6601e)

Platform publishing markers: web

### Updates

- Verify Schoolday schema and chat acceptance and harden regression coverage
- Extend offline game and signed quiz checks with iOS revocation coverage
- Normalize institution registration names across Schoolday clients

## schoolday-published/web/v0.0.444/c1f9c1ffd6ccae26ea9a0817c442495a8597dd52

Status: **tagged** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/c1f9c1ffd6ccae26ea9a0817c442495a8597dd52)

Platform publishing markers: web

### Updates

- Expand read-only privacy impact inventory for SD-006
- Bind room cache reconciliation to the expected account
- Advance eight Schoolday backlog tasks with focused regression coverage
- Advance five more Schoolday tasks and update the implementation tracker

### Documentation

- docs(backlog): reconcile Schoolday task statuses with verified evidence [skip ci]
- docs(backlog): close SD-009 on automated acceptance [skip ci]

### Features

- Add opt-in native biometric app lock for SD-057

## schoolday-published/web/v0.0.443/6e992eac29cdaf33d6657e04ba749068471c7997 / v0.0.443

Status: **published** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/6e992eac29cdaf33d6657e04ba749068471c7997)

Platform publishing markers: web

### Updates

- Schoolday: verify signed offline quiz integrity and rollback
- Schoolday: stage default-off private class notice pin API
- Show read-only notices only in eligible official class rooms

## schoolday-published/web/v0.0.442/27872be86c625ae1765bab4390826af102675183

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/27872be86c625ae1765bab4390826af102675183)

Platform publishing markers: web

### Updates

- Schoolday: retry queued group joins on foreground reconnect

## schoolday-published/web/v0.0.441/e7955b6a399944233099f74aefb6afdab7bfcfac

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/e7955b6a399944233099f74aefb6afdab7bfcfac)

Platform publishing markers: web

### Updates

- Schoolday: show browser storage estimates and persistence status

## schoolday-published/web/v0.0.440/cf07811d27b5c4ed70e971e225981c1e1c223e61

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/cf07811d27b5c4ed70e971e225981c1e1c223e61)

Platform publishing markers: web

### Updates

- Schoolday: verify offline recovery across browser engines

## schoolday-published/android/v0.0.443/08506d97a2ea31603c59f43998380a508f3cd5a7 / schoolday-published/ios/v0.0.445/08506d97a2ea31603c59f43998380a508f3cd5a7 / schoolday-published/web/v0.0.439/08506d97a2ea31603c59f43998380a508f3cd5a7

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/08506d97a2ea31603c59f43998380a508f3cd5a7)

Platform publishing markers: android, ios, web

### Updates

- Schoolday: add consented private support diagnostics

## schoolday-published/web/v0.0.438/863fd359a73cb39e70b70992c2ded160822741f7

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/863fd359a73cb39e70b70992c2ded160822741f7)

Platform publishing markers: web

### Fixes

- Schoolday: verify private profile copy and recover demo storage

### Updates

- Schoolday: refresh web notification consent and respect revocation

## schoolday-published/android/v0.0.442/8cdddc8e0cc8c3c235ea9136e31a81df0f6073a2 / schoolday-published/ios/v0.0.444/8cdddc8e0cc8c3c235ea9136e31a81df0f6073a2 / schoolday-published/web/v0.0.437/8cdddc8e0cc8c3c235ea9136e31a81df0f6073a2 / v0.0.437

Status: **published** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/8cdddc8e0cc8c3c235ea9136e31a81df0f6073a2)

Platform publishing markers: android, ios, web

### Updates

- Schoolday: improve Study-to-Play preview and browser call fallbacks
- Merge 786bbbe051deb1dd086ecb463d75a201f25c7884 into 19d2cf1ed842fd21354ede424bf3b18c27ebd1f7

### Fixes

- Fix React scenario readiness in the calling browser fixture

## schoolday-published/android/v0.0.441/19d2cf1ed842fd21354ede424bf3b18c27ebd1f7 / schoolday-published/ios/v0.0.443/19d2cf1ed842fd21354ede424bf3b18c27ebd1f7 / schoolday-published/web/v0.0.436/19d2cf1ed842fd21354ede424bf3b18c27ebd1f7 / v0.0.436

Status: **published** · 6 commits · [Source](https://github.com/aidilazharo/schoolday/commit/19d2cf1ed842fd21354ede424bf3b18c27ebd1f7)

Platform publishing markers: android, ios, web

### Updates

- SD-010: prevent lost Schoolday web updates across tabs
- Only deliver queued group joins once the API confirms account binding
- SD-050 groundwork: reconcile authorized offline chat history
- SD-006 groundwork: authenticated privacy requests and retention controls
- Validate Schoolday storage, privacy and history together
- Merge pull request #280 from aidilazharo/codex-validation/sd010-multi-tab-storage-20261218

## schoolday-published/ios/v0.0.442/94ed272dd33a3a06a437d19a271838ee24b07994

Status: **tagged** · 5 commits · [Source](https://github.com/aidilazharo/schoolday/commit/94ed272dd33a3a06a437d19a271838ee24b07994)

Platform publishing markers: ios

### Updates

- SD-005: approved moderation and appeal migrations with append-only runtime policy
- Merge PR #274: approved Schoolday moderation and appeals migrations
- Candidate: validate iOS cache protection and message delivery recovery
- Merge pull request #273 from aidilazharo/codex-validation/critical-ios-20261218

### Fixes

- Fix iOS cache migration simulator fixtures without weakening device protection

## schoolday-published/android/v0.0.440/75bf3bc7b32d42b3888563ea8b71fb40fa2f86c9 / schoolday-published/web/v0.0.435/75bf3bc7b32d42b3888563ea8b71fb40fa2f86c9 / v0.0.435

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/75bf3bc7b32d42b3888563ea8b71fb40fa2f86c9)

Platform publishing markers: android, web

### Updates

- Candidate: validate Schoolday institution access, offline demo, and chat sync
- Merge PR #272: tested Schoolday institution, offline, and messaging changes

## schoolday-published/android/v0.0.439/c986cfa9fd8c1ad2c6ab732694102596e1e75e9c

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/c986cfa9fd8c1ad2c6ab732694102596e1e75e9c)

Platform publishing markers: android

### Updates

- SD-002: Rehearse PostgreSQL backup and restore in isolation
- Merge pull request #269: SD-002 PostgreSQL backup and restore rehearsal

## schoolday-published/ios/v0.0.441/0a07bff2e6e6e33165350f1e10d474509d911fa4 / schoolday-published/web/v0.0.434/0a07bff2e6e6e33165350f1e10d474509d911fa4 / v0.0.434

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/0a07bff2e6e6e33165350f1e10d474509d911fa4)

Platform publishing markers: ios, web

### Features

- feat(auth): add one-time Schoolday account recovery (SD-001)

### Updates

- Merge pull request #268: SD-001 account recovery

## schoolday-published/web/v0.0.433/11fc13e171f492e65a79c91b2247a76a79dfb081 / v0.0.433

Status: **published** · 17 commits · [Source](https://github.com/aidilazharo/schoolday/commit/11fc13e171f492e65a79c91b2247a76a79dfb081)

Platform publishing markers: web

### Updates

- SD-008: keep the web storage worker queue alive after a reply failure
- SD-009: stage verified legacy SQLite snapshots in OPFS
- SD-009: persist verified OPFS mirror with durable demo fallback
- SD-010: coordinate demo storage updates across tabs
- SD-028: verify the chat entry defers the web game chunk
- SD-028: bound private chat rendering and add opt-in encrypted history pages
- SD-028: wire older encrypted pages into the web chat window
- SD-028: search loaded private chat locally and verify real history fixtures
- SD-028: bound institutional room rendering and search recent messages
- SD-028: page and search authorized room history
- SD-029: verify the installed web shell reopens offline
- SD-029: verify keyboard accessibility and shell reinstall after site data loss
- Merge pull request #264 from aidilazharo/codex-validation/sd-029-offline

### Build, testing and maintenance

- test(web): verify offline shell across build paths (SD-029)
- test(api): make top-ten privacy fixture deterministic
- ci: run non-publishing web and native checks on validation PRs
- test(api): use a scored quiz for the ranking fixture

## schoolday-published/android/v0.0.438/f0e7394cd7cb7598a7609389a9494c3dd99d2bcd / schoolday-published/web/v0.0.432/f0e7394cd7cb7598a7609389a9494c3dd99d2bcd / v0.0.432

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/f0e7394cd7cb7598a7609389a9494c3dd99d2bcd)

Platform publishing markers: android, web

### Updates

- Record Schoolday cross-platform development preference

### Fixes

- Repair Schoolday deployment checks and store publishing diagnostics

## schoolday-published/ios/v0.0.440/bd5857f292f97d15def94859c8ae3028929758c6

Status: **tagged** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/bd5857f292f97d15def94859c8ae3028929758c6)

Platform publishing markers: ios

### Features

- Add isolated Apple review demo account and configurable login code

### Updates

- Email demo login challenges through the standard delivery path
- Test demo code reuse on the existing API
- Use the existing API runtime secret for the seeded demo login
- Document existing API demo email delivery
- Backfill missing primary institutions with Universiti Malaya
- Align iOS secondary menu width with footer navigation

## schoolday-published/ios/v0.0.439/549842e8bbaf2e90247c0e3d18c6cec139ac1cb6

Status: **tagged** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/549842e8bbaf2e90247c0e3d18c6cec139ac1cb6)

Platform publishing markers: ios

### Build, testing and maintenance

- chore(api): declare initial API source version 0.0.1

### Fixes

- fix(auth): retain reusable 30-day login codes and update Brevo email and tests

### Features

- feat(ios): add local Dynamic Island Live Activities and signed widget opt-in

## schoolday-published/ios/v0.0.438/03c6cc4870e682243a806bd5a044ebc807171523

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/03c6cc4870e682243a806bd5a044ebc807171523)

Platform publishing markers: ios

### Updates

- Plan Schoolday World game replacement and phased implementation

### Fixes

- Fix iOS store screenshot dimensions, capture native review assets and verify publication

## schoolday-published/android/v0.0.437/2c5388a4b41beae4a67af475f14103a10b05323f / schoolday-published/ios/v0.0.437/2c5388a4b41beae4a67af475f14103a10b05323f

Status: **tagged** · 36 commits · [Source](https://github.com/aidilazharo/schoolday/commit/2c5388a4b41beae4a67af475f14103a10b05323f)

Platform publishing markers: android, ios

### Updates

- Set phone portrait and tablet landscape orientation: Schoolday-Info.plist
- Set phone portrait and tablet landscape orientation: build-ios-signed.sh
- Set phone portrait and tablet landscape orientation: AndroidManifest.xml
- Choose orientation using Android values resource configuration
- Choose orientation using Android values-sw600dp resource configuration
- Request device-specific orientation in supported installed mobile web apps
- Link public terms from apps/web/index.html
- Link public terms from apps/web/ms/index.html
- Link public terms from apps/web/zh/index.html
- Link public terms from apps/web/ta/index.html
- Link public terms from apps/web/privacy/index.html
- Link public terms from apps/web/privacy/ms/index.html
- Link public terms from apps/web/privacy/zh/index.html
- Link public terms from apps/web/privacy/ta/index.html
- Localize iOS authentication, derive private NRIC fields and load offline institution cache
- Localize Android registration, derive NRIC preview and reuse offline institution cache
- Localize web registration with offline directory and NRIC preview
- Bundle Malaysian institution catalogue for offline registration: project.yml
- Bundle Malaysian institution catalogue for offline registration: build.gradle.kts
- Bundle Malaysian institution catalogue for offline registration: registrationPresentation.ts
- Bundle Malaysian institution catalogue for offline registration: LiveSchoolday.kt
- Bundle Malaysian institution catalogue for offline registration: LiveSchooldayView.swift
- Load offline bundled institution data on native devices
- Validate registration presentation and shared catalogue configuration

### Fixes

- Resolve orientation at activity startup for the current device size
- Fix Android photo framing, fixed navigation, billing catalogue and launcher branding
- Fix Schoolday publishing blockers across Android, iOS, web and PostgreSQL CI

### Features

- Add orientation configuration checks to release validation
- Add bilingual public Schoolday Terms of Service
- Add four-language registration strings and local NRIC presentation

## schoolday-published/android/v0.0.436/b68f13edf04541780154aae0f6f4de57a53918bb

Status: **tagged** · 17 commits · [Source](https://github.com/aidilazharo/schoolday/commit/b68f13edf04541780154aae0f6f4de57a53918bb)

Platform publishing markers: android

### Updates

- Persist deduplicated offline group join requests per session
- Queue iOS joins locally and synchronize from authenticated app lifecycle
- Make Android group joining offline-first without blocking other results
- Sync saved Android join intents throughout signed-in session
- Queue web group requests locally and synchronize via signed-in room poll
- Create iOS assessment dashboard and individual scored subject pages
- Create Android assessment dashboard and completed subject percentages
- Separate web assessment pages and display completed percentages
- Allow existing scored web quiz to render in a dedicated page
- Render general knowledge assessment in its own web page
- Reuse Android scored quiz content in full assessment page
- Show Android general knowledge quiz directly on assessment page
- Retry directory and assessment downloads silently and retain unconfirmed join intents
- Refresh Android offline institution catalogue automatically
- Keep web catalogue sync automatic and preserve pending request updates
- Use offline join queue in alternate Android group directory too

### Features

- Add durable Android group join outbox

## schoolday-published/android/v0.0.435/f241a531e202a355f692896690eee275f1d106e1 / schoolday-published/web/v0.0.431/f241a531e202a355f692896690eee275f1d106e1 / v0.0.431

Status: **published** · 11 commits · [Source](https://github.com/aidilazharo/schoolday/commit/f241a531e202a355f692896690eee275f1d106e1)

Platform publishing markers: android, web

### Updates

- Separate leaderboard display names from public profile access
- iOS offline ranking cache and floating material footer with sliding menu
- Offline ranking refresh and floating footer: LiveAwards.kt
- Offline ranking refresh and floating footer: LiveSchoolday.kt
- Offline ranking refresh and floating footer: InstitutionRooms.kt
- Offline ranking refresh and floating footer: LiveLeaderboard.tsx
- Offline ranking refresh and floating footer: LiveApp.tsx
- Style floating glass footer and upward submenu transition
- Test ranking display names and private identity protection
- Retain session-bound ranking snapshot across screen navigation

## schoolday-published/android/v0.0.434/cde49b90c16406c77c6e90782bf909500c92c59c / schoolday-published/web/v0.0.430/cde49b90c16406c77c6e90782bf909500c92c59c / v0.0.430

Status: **published** · 12 commits · [Source](https://github.com/aidilazharo/schoolday/commit/cde49b90c16406c77c6e90782bf909500c92c59c)

Platform publishing markers: android, web

### Features

- Add verified age cohort and relationship policy for friendships
- Add age-appropriate relationship rules and profile safety actions

### Updates

- Apply verified friendship policy to profile requests and chat access
- Enforce verified pair policy in contacts and private conversations
- Cover verified age cohorts, explicit relationships and ongoing chat eligibility
- Document operator verification and deployment requirements
- Fail closed on conflicting age verification and restrict under-six relationships

## schoolday-published/android/v0.0.433/599599fa0480bc000a8757480999fc8c23e8558f / schoolday-published/web/v0.0.429/599599fa0480bc000a8757480999fc8c23e8558f / v0.0.429

Status: **published** · 24 commits · [Source](https://github.com/aidilazharo/schoolday/commit/599599fa0480bc000a8757480999fc8c23e8558f)

Platform publishing markers: android, web

### Features

- Implement iOS communication notification branding
- Add room-scoped mutual friend requests and private chat entry
- Add iOS profile friend request and accepted-friend chat controls
- Add profile friendship controls: InstitutionRooms.kt
- Add profile friendship controls: LiveSchoolday.kt
- Add profile friendship controls: InstitutionRooms.tsx
- Add profile friendship controls: LiveApp.tsx

### Updates

- Deliver group logo metadata and opt-in iOS signing configuration
- Support separately provisioned communication notification extension
- Test group notification payload and document extension release
- Require accepted friendship for private invitations, join, list and messaging
- Place web friend actions beneath profile name
- Cover mutual acceptance, direct invite rejection and blocking in integration tests
- Serialize accepted-friend checks with contact revocation
- Test friend status, accepted relationship gate and eligibility

## schoolday-published/android/v0.0.432/984f4bdebc32e0b17d4f91db8810a5198c1da737 / schoolday-published/web/v0.0.428/984f4bdebc32e0b17d4f91db8810a5198c1da737

Status: **tagged** · 8 commits · [Source](https://github.com/aidilazharo/schoolday/commit/984f4bdebc32e0b17d4f91db8810a5198c1da737)

Platform publishing markers: android, web

### Updates

- Support all-age store purchase eligibility: production-settlement.mjs
- Support all-age store purchase eligibility: production-stripe.mjs
- Support all-age store purchase eligibility: production-native.mjs
- Support all-age store purchase eligibility: LiveSchooldayView.swift
- Support all-age store purchase eligibility: LivePayments.kt
- Support all-age store purchase eligibility: LivePayments.tsx
- Document and test age-neutral native payments

## schoolday-published/android/v0.0.431/0eeee63a56a9d1cce360325941aec4fa12f9a151 / schoolday-published/ios/v0.0.436/0eeee63a56a9d1cce360325941aec4fa12f9a151 / schoolday-published/web/v0.0.427/0eeee63a56a9d1cce360325941aec4fa12f9a151

Status: **tagged** · 6 commits · [Source](https://github.com/aidilazharo/schoolday/commit/0eeee63a56a9d1cce360325941aec4fa12f9a151)

Platform publishing markers: android, ios, web

### Updates

- Show group chat sender profile avatars: avatars.mjs
- Show group chat sender profile avatars: accounts.mjs
- Show group chat sender profile avatars: LiveSchooldayView.swift
- Show group chat sender profile avatars: InstitutionRooms.kt
- Show group chat sender profile avatars: InstitutionRooms.tsx
- Test room sender avatar access and integrity

## schoolday-published/android/v0.0.430/87b5af978587026f2d8811dbf27f1c3e40d12e2e / schoolday-published/ios/v0.0.435/87b5af978587026f2d8811dbf27f1c3e40d12e2e / schoolday-published/web/v0.0.426/87b5af978587026f2d8811dbf27f1c3e40d12e2e / v0.0.426

Status: **published** · 11 commits · [Source](https://github.com/aidilazharo/schoolday/commit/87b5af978587026f2d8811dbf27f1c3e40d12e2e)

Platform publishing markers: android, ios, web

### Updates

- Test safe Google Play diagnostics and review protection
- Allow all-age registration: accounts.mjs
- Allow all-age registration: LiveApp.tsx
- Allow all-age registration: LiveSchoolday.kt
- Allow all-age registration: LiveSchooldayView.swift
- Allow all-age registration: postgres.integration.mjs
- Allow all-age registration: registration-layout.test.mts
- Clarify registration age scope in privacy notice
- Clarify registration age scope in Tamil privacy notice

## schoolday-published/web/v0.0.425/670e90cc6f8c0803e12b97a813d158524f99e44e

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/670e90cc6f8c0803e12b97a813d158524f99e44e)

Platform publishing markers: web

### Updates

- Align responsive room fixture with photos and polls API contracts
- Diagnose Google Play edit failures and preserve pending review

## schoolday-published/web/v0.0.424/189d329a9b805c1ba5b95dd36deebefd3bbd4b34

Status: **tagged** · 12 commits · [Source](https://github.com/aidilazharo/schoolday/commit/189d329a9b805c1ba5b95dd36deebefd3bbd4b34)

Platform publishing markers: web

### Features

- Add controlled WebRTC pilot: 027-room-calls.sql
- Add controlled WebRTC pilot: room-calls.mjs
- Add controlled WebRTC pilot: LiveRoomCalls.tsx
- Add controlled WebRTC pilot: room-calls.test.mjs

### Updates

- Integrate Schoolday TURN calling: accounts.mjs
- Integrate Schoolday TURN calling: production-db.mjs
- Integrate Schoolday TURN calling: production-db.test.mjs
- Integrate Schoolday TURN calling: ChatChrome.tsx
- Integrate Schoolday TURN calling: LiveApp.tsx
- Integrate Schoolday TURN calling: README.md

### Fixes

- Fix chat thread crash when media list response is incomplete

## schoolday-published/android/v0.0.429/5788ecc2face8452cfed6a186251a3fc5f5430d8 / schoolday-published/ios/v0.0.434/5788ecc2face8452cfed6a186251a3fc5f5430d8

Status: **tagged** · 10 commits · [Source](https://github.com/aidilazharo/schoolday/commit/5788ecc2face8452cfed6a186251a3fc5f5430d8)

Platform publishing markers: android, ios

### Features

- Add 026-room-message-actions.sql
- Add room-message-actions.mjs
- Implement group message actions: accounts.mjs
- Implement group message actions: production-db.mjs
- Implement group message actions: production-db.test.mjs
- Implement group message actions: postgres.integration.mjs
- Implement group message actions: InstitutionRooms.tsx
- Implement group message actions: InstitutionRooms.kt
- Implement group message actions: LiveSchooldayView.swift

## schoolday-published/android/v0.0.428/ea60448355b48a7339b9a94aad230dda7ef808cd / schoolday-published/ios/v0.0.433/ea60448355b48a7339b9a94aad230dda7ef808cd

Status: **tagged** · 13 commits · [Source](https://github.com/aidilazharo/schoolday/commit/ea60448355b48a7339b9a94aad230dda7ef808cd)

Platform publishing markers: android, ios

### Features

- Add guarded Android and TestFlight beta testing manager
- Add opt-in 24-hour TestFlight build retention with replacement safeguards

### Updates

- Validate beta manager changes on push and report TestFlight review states
- Detect published mobile builds and reconcile beta releases on schedule
- Correct marker pattern and use detected build in both iOS paths
- Simplify web Connect to group-only navigation and update responsive checks
- Share authorized notification group branding lookup
- Include authorized group identity in notification inbox
- Use current subgroup identity in push delivery
- Render group names and avatars in web notifications
- Render group names and avatars in Android notifications
- Render group names and avatars in iOS notifications
- Cover notification branding authorization rules

## schoolday-published/android/v0.0.427/4f342f63169e69e7d9950cd2b7a1e460271a9cba / schoolday-published/ios/v0.0.432/4f342f63169e69e7d9950cd2b7a1e460271a9cba

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/4f342f63169e69e7d9950cd2b7a1e460271a9cba)

Platform publishing markers: android, ios

### Build, testing and maintenance

- test(db): verify top-ten leaderboard contract without weakening privacy checks

### Fixes

- Fix native profile institution loading and expose real purchase wallets

## schoolday-published/android/v0.0.426/16a637a8d337545629d95964a3b31d16f7431158 / schoolday-published/ios/v0.0.431/16a637a8d337545629d95964a3b31d16f7431158

Status: **tagged** · 8 commits · [Source](https://github.com/aidilazharo/schoolday/commit/16a637a8d337545629d95964a3b31d16f7431158)

Platform publishing markers: android, ios

### Features

- Add searchable KPM co-curricular catalog with institution duplicate protection
- Add chat message actions, recent search and date dividers across clients

### Updates

- Record selected primary institution at registration and show eligible ranking logos
- Polish avatar ring, clarify ranking consent and test affiliation privacy
- Redesign profile settings hub and daily activity points statement
- Simplify footer menus, relocate app information and align ranking institution logos
- Allow existing members to select primary institution and retain private chat via Contacts

### Fixes

- fix(db): review migration 025 and verify exact production upgrade plan

## schoolday-published/android/v0.0.425/a520bccc5c1b86955623e6c2d7414ea5c83c4743 / schoolday-published/ios/v0.0.430/a520bccc5c1b86955623e6c2d7414ea5c83c4743

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/a520bccc5c1b86955623e6c2d7414ea5c83c4743)

Platform publishing markers: android, ios

### Updates

- Simplify chat media and navigation, add avatar processing rings and top ten rankings

## schoolday-published/android/v0.0.424/44e9a65002a1617bda071f7abaa55ef5a58d3794 / schoolday-published/ios/v0.0.429/44e9a65002a1617bda071f7abaa55ef5a58d3794

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/44e9a65002a1617bda071f7abaa55ef5a58d3794)

Platform publishing markers: android, ios

### Features

- Enable authorized group media delivery and scanned documents across clients

### Updates

- Make media retry state explicit and preserve edited captions

## schoolday-published/android/v0.0.423/04506eced44a9590d7652795c24462ee6424653f / schoolday-published/ios/v0.0.428/04506eced44a9590d7652795c24462ee6424653f / schoolday-published/web/v0.0.423/04506eced44a9590d7652795c24462ee6424653f

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/04506eced44a9590d7652795c24462ee6424653f)

Platform publishing markers: android, ios, web

### Updates

- Improve game boards and compact navigation; reuse registration eligibility in purchase UI

## schoolday-published/android/v0.0.422/2b5e330b39fb016f61369fdd8d4a3f00fb2027a2 / schoolday-published/ios/v0.0.427/2b5e330b39fb016f61369fdd8d4a3f00fb2027a2 / schoolday-published/web/v0.0.422/2b5e330b39fb016f61369fdd8d4a3f00fb2027a2 / v0.0.422

Status: **published** · 6 commits · [Source](https://github.com/aidilazharo/schoolday/commit/2b5e330b39fb016f61369fdd8d4a3f00fb2027a2)

Platform publishing markers: android, ios, web

### Features

- Add gated FFmpeg video validation, private delivery and iOS gallery video sync
- Enable purchases after unambiguous registered NRIC adult age confirmation

### Updates

- Render iOS group photos inline without chat bubbles
- Report independent production payment provider readiness and Apple sandbox diagnostics

### Fixes

- Recover schema rollout independently and wait for verified production readiness
- Fix duplicate migration number and reviewed production migration policy

## schoolday-published/ios/v0.0.426/021760688e56c1c3430b9be9ff03c3ae7a4eb626

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/021760688e56c1c3430b9be9ff03c3ae7a4eb626)

Platform publishing markers: ios

### Updates

- Sanitize photo uploads with Sharp and preserve document quarantine
- Queue iOS chat photos and videos on device before cloud delivery

## schoolday-published/ios/v0.0.425/3e1c4a95d19aa8ef6036d9ee6e0864ab57cd9a98

Status: **tagged** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/3e1c4a95d19aa8ef6036d9ee6e0864ab57cd9a98)

Platform publishing markers: ios

### Updates

- Load iOS group chats from protected local history before server synchronization
- Test local chat cache persistence, isolation, expiration and removal
- Restore valid local session immediately for offline chat launch

## schoolday-published/ios/v0.0.424/8d3fb8d258d79577af1b436ed881b28297fc2b1a

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/8d3fb8d258d79577af1b436ed881b28297fc2b1a)

Platform publishing markers: ios

### Updates

- Cover group photo readiness and disabled delivery states

### Features

- Add protected session-scoped local room history cache

## schoolday-published/ios/v0.0.423/148163861d4e3775a7b9821bb5a6dd95940eed1b

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/148163861d4e3775a7b9821bb5a6dd95940eed1b)

Platform publishing markers: ios

### Updates

- Expose safe group photo readiness diagnostics to clients
- Improve camera and gallery upload readiness, scan progress and safe retry

## schoolday-published/ios/v0.0.422/ae16c98aff502d3c4e05bece81324d0d9350bed8

Status: **tagged** · 5 commits · [Source](https://github.com/aidilazharo/schoolday/commit/ae16c98aff502d3c4e05bece81324d0d9350bed8)

Platform publishing markers: ios

### Updates

- Improve iOS points wallet with purchase readiness and priced package cards
- Return owner-only NRIC adult classification using Malaysia calendar date
- Return confirmed NRIC birth date after private account ownership check
- Auto-preview NRIC birth date state and sex before private profile verification

### Features

- Add private Malaysian NRIC adult-age check to iOS points wallet

## schoolday-published/ios/v0.0.421/35610fd35c87a08e466ebde44cbad6d79644ee9d

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/35610fd35c87a08e466ebde44cbad6d79644ee9d)

Platform publishing markers: ios

### Fixes

- Fix iOS submenu to slide behind persistent footer navigation

## schoolday-published/ios/v0.0.420/7cbcd536434d1f5955808c0db0182e4d08e1879e

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7cbcd536434d1f5955808c0db0182e4d08e1879e)

Platform publishing markers: ios

### Fixes

- fix: Schoolday ios CI repair
- chore: record Schoolday ios codex CI-IOS-REPAIR

## schoolday-published/android/v0.0.421/5dcbc2b20e4e1366b9feee57cd54034c8a9f0184 / schoolday-published/web/v0.0.421/5dcbc2b20e4e1366b9feee57cd54034c8a9f0184

Status: **tagged** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/5dcbc2b20e4e1366b9feee57cd54034c8a9f0184)

Platform publishing markers: android, web

### Updates

- Show voter avatars and totals; implement interactive room quizzes on web, Android and iOS
- Navigate institution Groups as full screens with member-ranked discovery and search
- Keep iOS Buy points visible and explain Apple purchase eligibility and catalog blockers
- Keep footer navigation interactive inside modal menus and use monochrome menu styling
- Open public profiles as full pages with Facebook-inspired cover and avatar layout
- Prioritize production, CI and publishing recovery before implementation backlog

### Fixes

- Repair iOS quiz compilation, scheduler fixtures and transient schema recovery; use token-based cloud inventory

## schoolday-published/android/v0.0.420/d0b339fc106034b79ccc6c31be76fa3ea3b0c8c8 / schoolday-published/ios/v0.0.419/d0b339fc106034b79ccc6c31be76fa3ea3b0c8c8 / schoolday-published/web/v0.0.420/d0b339fc106034b79ccc6c31be76fa3ea3b0c8c8 / v0.0.420

Status: **published** · 22 commits · [Source](https://github.com/aidilazharo/schoolday/commit/d0b339fc106034b79ccc6c31be76fa3ea3b0c8c8)

Platform publishing markers: android, ios, web

### Fixes

- Implement anonymous iOS room polls and repair version navigation
- fix: Schoolday web CI repair
- chore: record Schoolday web Codex CI-WEB-REPAIR
- Repair PostgreSQL migration mirror and fail early on migration drift
- Fix PostgreSQL ranking name assertions
- Repair automatic production database migration and schema-blocked release recovery

### Updates

- Complete cross-platform interactive poll clients
- Remove obsolete text poll fallback after live poll implementation
- Extend private academic subgroup management across platforms
- Show default sender name in authorized room profile cards
- Simplify registration privacy notice across live clients
- Remove age wording from registration consent and validate NRIC dates
- Complete NRIC structural registration validation using JPN codes
- Extend pending login-code validity and redesign Schoolday verification email
- Align Malay privacy notice with unused login-code expiry
- Match live navigation to demo submenus and expose direct login code resend

### Features

- Implement open institution sub-group discovery, creation and joining
- Implement independent quarantined photo scanner and production photo gate
- Add gated production native store checkout, verification and wallet refund reconciliation
- Add private subgroup invitations and isolated academic sessions
- Add private account avatar editing across Schoolday platforms
- Implement consent-based contacts and external meeting scheduling across platforms

## schoolday-published/android/v0.0.419/350fed7c8b8e3266e43b70ddd7095e389dfcd852 / schoolday-published/ios/v0.0.418/350fed7c8b8e3266e43b70ddd7095e389dfcd852 / schoolday-published/web/v0.0.419/350fed7c8b8e3266e43b70ddd7095e389dfcd852 / v0.0.419

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/350fed7c8b8e3266e43b70ddd7095e389dfcd852)

Platform publishing markers: android, ios, web

### Updates

- Use approved monochrome three-dot chat logo across Schoolday platforms

## schoolday-published/android/v0.0.418/770c8aa154945b8308a0ee83c6bcecc98a737249 / schoolday-published/ios/v0.0.417/770c8aa154945b8308a0ee83c6bcecc98a737249 / schoolday-published/web/v0.0.418/770c8aa154945b8308a0ee83c6bcecc98a737249 / v0.0.418

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/770c8aa154945b8308a0ee83c6bcecc98a737249)

Platform publishing markers: android, ios, web

### Features

- Add build-bound version updates page to Schoolday Me

## schoolday-published/android/v0.0.417/caa0bd8387179a288b66841129c4ee13ef0e973d / schoolday-published/web/v0.0.417/caa0bd8387179a288b66841129c4ee13ef0e973d

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/caa0bd8387179a288b66841129c4ee13ef0e973d)

Platform publishing markers: android, web

### Features

- Add installed app version and Credits page to Me on all platforms

## schoolday-published/android/v0.0.416/c4243337b1c7446b77245771dbac468f7715ae56 / schoolday-published/ios/v0.0.416/c4243337b1c7446b77245771dbac468f7715ae56 / schoolday-published/web/v0.0.416/c4243337b1c7446b77245771dbac468f7715ae56 / v0.0.416

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/c4243337b1c7446b77245771dbac468f7715ae56)

Platform publishing markers: android, ios, web

### Updates

- Default institution notification titles on new registrations and prioritize subgroup implementation

## schoolday-published/android/v0.0.415/d1c271dd6307cd56f1eb8c3011ee8b5b6a705d1d / schoolday-published/ios/v0.0.415/d1c271dd6307cd56f1eb8c3011ee8b5b6a705d1d / schoolday-published/web/v0.0.415/d1c271dd6307cd56f1eb8c3011ee8b5b6a705d1d

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/d1c271dd6307cd56f1eb8c3011ee8b5b6a705d1d)

Platform publishing markers: android, ios, web

### Updates

- Separate unfinished implementation from deferred acceptance in Schoolday backlog

### Fixes

- Fix native production wallet display and add informed adult default profile visibility

## schoolday-published/web/v0.0.414/fff58f3e2d3e6eed07574cf8e82909ad793cb5e1

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/fff58f3e2d3e6eed07574cf8e82909ad793cb5e1)

Platform publishing markers: web

### Updates

- Verify SD-007 and enumerate remaining partial completion dependencies
- Prioritize implementation and isolate optional web workspace modules

## schoolday-published/web/v0.0.413/a33766b3a9cab87b40438d8ed021f42943144b0e

Status: **tagged** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/a33766b3a9cab87b40438d8ed021f42943144b0e)

Platform publishing markers: web

### Updates

- Audit SD-008 CI failure and browser worker regression coverage
- Complete PWA offline acceptance coverage for root and subpath hosting
- Record verified web CI and finalize offline test process lifecycle
- Audit release marker tracking and native publication evidence
- Verify offline session recovery without bypassing authentication

### Features

- Add native pilot safeguards regression checks for deferred experiments

### Fixes

- Audit offline recovery repair and native pilot safety checks

## schoolday-published/web/v0.0.412/e149ed41644034f3335130d2231a4e976d2c06e7

Status: **tagged** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/e149ed41644034f3335130d2231a4e976d2c06e7)

Platform publishing markers: web

### Updates

- Record SD-048 and SD-049 native accessibility implementation evidence
- Move live web catalogue and encrypted outbox into storage worker
- Record SD-008 storage worker implementation and remaining SQLite acceptance

### Fixes

- Fix worker test compatibility and exercise built IndexedDB worker in browser

## schoolday-published/android/v0.0.414/7f5311bf9f35c64e8196afb2604aebc911e5fe9b / schoolday-published/ios/v0.0.414/7f5311bf9f35c64e8196afb2604aebc911e5fe9b

Status: **tagged** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7f5311bf9f35c64e8196afb2604aebc911e5fe9b)

Platform publishing markers: android, ios

### Updates

- Record SD-007 implementation evidence and update release policy
- Improve native navigation and accessibility for Schoolday chats

## schoolday-published/web/v0.0.411/9773a24680968e1f653e4b2e30a0e86fc6e762f9

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/9773a24680968e1f653e4b2e30a0e86fc6e762f9)

Platform publishing markers: web

### Fixes

- Add installable Schoolday PWA and repair institution directory CI fixture

## schoolday-published/android/v0.0.413/8b1ce3bcd3e3ee8d55fcfac9da6639e84143d2b9 / schoolday-published/ios/v0.0.413/8b1ce3bcd3e3ee8d55fcfac9da6639e84143d2b9

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/8b1ce3bcd3e3ee8d55fcfac9da6639e84143d2b9)

Platform publishing markers: android, ios

### Updates

- Publish Schoolday on main pushes instead of hourly schedules

## schoolday-published/ios/v0.0.412/9c63d67f093a496470f2b5f2a50e573102cb96ea

Status: **tagged** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/9c63d67f093a496470f2b5f2a50e573102cb96ea)

Platform publishing markers: ios

### Updates

- Honor cron DO_TOKEN for Schoolday DigitalOcean checks and deployment

## schoolday-published/android/v0.0.412/aa7711baccbd592920361ead339c1d6d964cf32d

Status: **tagged** · 12 commits · [Source](https://github.com/aidilazharo/schoolday/commit/aa7711baccbd592920361ead339c1d6d964cf32d)

Platform publishing markers: android

### Updates

- Improve profile registration and private NRIC preview with consent-based ranking names
- Refresh ranking profile consent and return notification settings to profile
- Redesign chat attachment grid and poll/event creator forms
- Accept Base64 Google Play billing credentials in the Schoolday API
- Open room sender public profiles across web, Android and iOS
- Wire gated production Stripe checkout, settlement and spendable web wallet
- Always provide a privacy-preserving room member profile
- Automate production migration plan approval with exact-main CI and fresh backups

### Features

- Add controlled group photo publication and iOS send path
- Add fail-closed production payment provider preflight
- Add Malaysia and world general knowledge and year-based school subject practice

### Fixes

- Add isolated production payment settlement ledger and repair migration CI assertion

## schoolday-published/android/v0.0.411/36010c58ef36b41d540b19799b1e43b809c33767 / schoolday-published/ios/v0.0.411/36010c58ef36b41d540b19799b1e43b809c33767

Status: **tagged** · 24 commits · [Source](https://github.com/aidilazharo/schoolday/commit/36010c58ef36b41d540b19799b1e43b809c33767)

Platform publishing markers: android, ios

### Updates

- Normalize institution group names and add MARA MRSM school catalogue
- Support exact institution logo IDs and reviewed offline logo imports
- Queue authenticated offline peer group message and media synchronization
- Cache institution catalogues locally and negotiate version-only refreshes
- Reset branded notification preference atomically on device reassignment
- Improve Android branding, startup recovery and notification permission onboarding
- Respect web push disable during registration and clear unauthorized rooms
- Use Schoolday logo when institution notification artwork is unavailable
- Use subgroup notification title with parent institution logo
- Run fail-closed production database self-check and schema recovery in Schoolday cloud checks
- Advance Schoolday channel versions only after verified publishing success
- Restore exact shell guard without replacement-string expansion
- Ignore generated notification crests in managed release checkout

### Features

- Enable automatic private activity rankings and queue academic groups and local-first messaging
- Implement bounded group sync inventory planning and ciphertext chunk validation
- Add opt-in institution branded group push alerts and local crest presentation
- Enable contextual camera and gallery attachment previews in chat composers
- Add chat quiz event and poll drafts with configurable media points policy
- Add pull-to-refresh to web chat and institution list
- Add Android pull-to-refresh for chat groups and directory
- Add iOS pull-to-refresh for chat group list and catalogue

### Fixes

- Fix institution normalization regex blocking API and database integration CI
- Repair corrupted server runner and test guarded database recovery
- Bound production schema health checks and recover verified API timeout

## schoolday-published/android/efd15a5fa587e674a58191e3e8aed27b0a0024d0 / schoolday-published/ios/efd15a5fa587e674a58191e3e8aed27b0a0024d0 / schoolday-published/web/efd15a5fa587e674a58191e3e8aed27b0a0024d0 / v0.0.410

Status: **published** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/efd15a5fa587e674a58191e3e8aed27b0a0024d0)

Platform publishing markers: android, ios, web

### Updates

- Improve opt-in device permissions and private pairing QR input across Schoolday platforms
- Expand Schoolday implementation backlog to 66 cross-platform tasks
- Prioritize eligible Schoolday feature implementation before maintenance

## schoolday-published/android/4161b9dba5d718cfdb2295870696ea6526a58c23 / schoolday-published/ios/4161b9dba5d718cfdb2295870696ea6526a58c23 / schoolday-published/web/4161b9dba5d718cfdb2295870696ea6526a58c23 / v0.0.407

Status: **published** · 23 commits · [Source](https://github.com/aidilazharo/schoolday/commit/4161b9dba5d718cfdb2295870696ea6526a58c23)

Platform publishing markers: android, ios, web

### Features

- Add isolated sandbox purchase ledger and replay protection
- Implement isolated Stripe test checkout, signed webhook settlement and native sandbox verification
- Add sandbox purchase catalog and verified purchase history to Web Wallet
- Add Android license-test billing flow and isolated sandbox purchase history
- Add StoreKit sandbox purchases with account binding, recovery and separate credit history

### Updates

- Route sandbox settlement and signed webhook through production API with least-privilege migration grants
- Integrate production API sandbox credits into Web Awards Wallet
- Expose separate test credits in native Wallet and require explicit debug billing opt-in
- Document isolated sandbox order and ledger in PostgreSQL schema
- Cover sandbox-only configuration, signed test events and receipt/account binding
- Exercise production wallet access and deny unapproved sandbox purchases
- Document payment sandbox provider setup and required live-money release gates
- Record sandbox implementation and remaining live payment gates
- Support encrypted Base64 Firebase service account credentials with strict format and project validation
- Use Base64 Firebase credentials in push readiness and delivery worker
- Test Base64 and legacy Firebase credentials, rejection of invalid or mismatched configuration

## schoolday-published/android/f803b4d5a68106b7d0dc79c811770f5fe808a3ee / schoolday-published/ios/f803b4d5a68106b7d0dc79c811770f5fe808a3ee / schoolday-published/web/f803b4d5a68106b7d0dc79c811770f5fe808a3ee / v0.0.384

Status: **published** · 74 commits · [Source](https://github.com/aidilazharo/schoolday/commit/f803b4d5a68106b7d0dc79c811770f5fe808a3ee)

Platform publishing markers: android, ios, web

### Fixes

- Fix false Autodeploy rejection when doctl omits false boolean and verify full app source
- Fix macOS Bash nounset crash in iOS signing when push is disabled

### Updates

- Regression-test omitted disabled Autodeploy field and reject invalid values
- Preserve tracked iOS app icon during routine server and store asset generation
- Ignore generated store listing assets in managed checkout
- Verify routine asset generation leaves the managed release checkout clean
- Flatten joined web chat list and hide recognized institution abbreviation suffixes
- Remove Web institution dropdown and normalize names on search and chat headers
- Flatten iOS group list, remove institution picker and abbreviations, retain search and room context
- Remove Android group filter and repeated section headings; show clean institution titles
- Regression-test flat chat list and searchable hidden institution acronyms
- Integrate conversation-only navigation, call menu and attachment composer
- Hide Android main navigation while a group conversation is open
- Test hidden footer, accessible call and composer buttons, and mic-to-send switching
- Integrate learning API with authenticated routing and reviewed runtime grants
- Connect Awards leaderboard to authenticated API and reviewed database permissions
- Show top five members and consented profile view in Web Awards
- Activate Android Learn menu and top-five Awards rankings
- Keep leaderboard loading UI in Compose scope
- Cover real points ranking, opt-in and withdrawal, and private learning record isolation
- Disclose learning data and optional member-visible leaderboard information
- Document learning scope, ranking privacy and migration rollout
- Wire message events and push delivery into production API and migration grants
- Integrate Web push service worker and notification navigation
- Register APNs tokens through native iOS app delegate and foreground notifications
- Configure opt-in signed APNs builds, release inputs and PostgreSQL schema definitions
- Test provider validation, privacy and idempotent notification enqueue
- Verify group and private notification deduplication, read state and access isolation
- Track notification implementation and remaining provider acceptance work
- Document exact notification setup, privacy defaults and delivery acceptance
- Preserve opaque committed icon and normalize RGB only in isolated signed iOS builds
- Regression-test signed iOS archive arguments for unset, empty and enabled push settings
- Run iOS signing argument regression before publishing

### Features

- Add accessible WhatsApp-style chat header and composer controls
- Implement native Android group chat header, attachment composer and thread visibility
- Implement iOS full-screen group chat, voice/video actions and WhatsApp-style composer
- Add private learning records and real quiz/progress reporting
- Add opt-in Awards rankings and limited public profiles
- Implement synced learning records and progress screens for Web
- Enable all Learn destinations and place rankings at top of Awards
- Implement native Android learning planner, progress and Awards leaderboard
- Implement native iOS Learn screens and member-visible Awards rankings
- Add session-bound device registrations and durable notification inbox/outbox
- Implement authenticated inbox, device registration, opt-out, and transactional message enqueue
- Add bounded delivery worker with Web Push, FCM HTTP v1 and APNs transports
- Add Web notification inbox, unread badge, explicit push permission and test controls
- Add Android FCM permission, opt-in registration, foreground inbox and notification service
- Enable optional Android Firebase configuration and notification navigation
- Add iOS notification permission, inbox, APNs token refresh and test controls
- Add explicit production APNs entitlement for push-enabled signed builds

## schoolday-published/ios/76b8ff38919ba1808bfa9caf8f42775b00256e66

Status: **tagged** · 50 commits · [Source](https://github.com/aidilazharo/schoolday/commit/76b8ff38919ba1808bfa9caf8f42775b00256e66)

Platform publishing markers: ios

### Updates

- Remove registration confirmation pop-up; retain inline age and privacy notice
- Wire authenticated awards routes and reviewed migration grants
- Verify authenticated awards persistence and owner isolation in PostgreSQL integration tests
- Document Awards functionality, privacy boundaries and safe production rollout
- Describe account-synced private Awards records in privacy notice
- Integrate authenticated Me routes and least-privilege schema grants
- Activate Android Me modules
- Test adult family consent, session revocation and private support isolation
- Document account features, consent, support operations and migration rollout
- Document production family sharing and private support data
- Read consent-scoped institution sharing in one bounded database snapshot
- Verify real membership names are disclosed only during valid adult consent
- Merge iOS institution discovery into joined group chat list and remove Community tab/version badge
- Search and join new institutions directly within Android chat list
- Remove Android Community tab and visible version text, route Connect to groups
- Combine institution discovery and joined chats into Web Connect, remove visible version
- Adapt live navigation and inline directory layout for four tabs
- Test merged Connect navigation, single search, direct group join and hidden build version
- Document combined live Connect navigation and acceptance criteria
- Remove bottom navigation selection box and emphasize active icon stroke
- Use bold selected SF Symbol with no background on iOS navigation
- Remove Android selection indicator and draw bold active outline icons
- Assert bottom navigation selected icon is bold without a filled box
- Align registration layout regression with approved inline disclosure
- Report exact production schema, community, auth and readiness release blockers safely
- Keep merged group search results reachable in compact landscape layout

### Features

- Add private production awards records and activity wallet API
- Implement Web Awards wallet and private records editors
- Enable all Awards destinations in live web navigation
- Implement native Android wallet and private Awards records
- Enable Awards screens in Android live navigation
- Implement iOS activity Wallet and editable private Credentials, Portfolio and Career
- Add production family consent, account security and private help requests
- Implement Web Family Settings and Help & safety screens
- Enable live Me destinations in Web menu
- Implement native Android family consent security and support screens
- Implement iOS native Me family, security and support screens
- Add guarded release recovery and explicit runner failure summaries

### Fixes

- Fix Swift quiz selection shadowing blocking iOS release
- Fix mobile responsive check by returning to visible group list before asserting search reset

## schoolday-published/android/4e14ddc29b91888b414c07dfbfc5e362d153aed8 / schoolday-published/web/4e14ddc29b91888b414c07dfbfc5e362d153aed8

Status: **tagged** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/4e14ddc29b91888b414c07dfbfc5e362d153aed8)

Platform publishing markers: android, web

### Fixes

- Fix Quick Quiz session transition and stale question recovery

### Updates

- Apply compact WhatsApp-inspired group chat design across clients

### Features

- Add authorized chat previews and distinguish accepted messages from refresh failures

## schoolday-published/web/d0ac1292e9fd70ab70885f495472e200c4f96245

Status: **tagged** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/d0ac1292e9fd70ab70885f495472e200c4f96245)

Platform publishing markers: web

### Fixes

- Fix Android store branding and add safe login delivery diagnostics

### Updates

- Improve login retry guidance across clients and bootstrap Play listing
- Refresh bilingual store marketing and support reviewed native screenshot uploads
- Specify local-first communication and offline media requirements

## schoolday-published/android/19de26e54b2c03d0282414ec7044f940348831c6 / schoolday-published/ios/19de26e54b2c03d0282414ec7044f940348831c6 / schoolday-published/web/19de26e54b2c03d0282414ec7044f940348831c6 / v0.0.253

Status: **published** · 5 commits · [Source](https://github.com/aidilazharo/schoolday/commit/19de26e54b2c03d0282414ec7044f940348831c6)

Platform publishing markers: android, ios, web

### Updates

- Return committed welcome point award only after new account registration
- Confirm one-time 100 welcome points after verified registration

## schoolday-published/ios/bc8a90ef760bd65b2c4a641c6f403f12957e07ee

Status: **tagged** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/bc8a90ef760bd65b2c4a641c6f403f12957e07ee)

Platform publishing markers: ios

### Updates

- Clarify secure 30-day sign-in and short-lived email code

## schoolday-published/web/ca5df2d2304804010ae734bceb9ee0ca4525068d / v0.0.244

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/ca5df2d2304804010ae734bceb9ee0ca4525068d)

Platform publishing markers: web

### Updates

- Report five recent publishing runs and actual build/upload job conclusions in hourly runner
- Test recent workflow reporting and distinguish skipped upload from successful release

## schoolday-published/android/6c5732766b8c1c375d833ca348fc7a4c40b60e17 / schoolday-published/ios/6c5732766b8c1c375d833ca348fc7a4c40b60e17

Status: **tagged** · 38 commits · [Source](https://github.com/aidilazharo/schoolday/commit/6c5732766b8c1c375d833ca348fc7a4c40b60e17)

Platform publishing markers: android, ios

### Updates

- Select Xcode 27+ and verify iOS SDK metadata in archive and IPA
- Require iOS SDK 27 in build, candidate validation and TestFlight upload
- Run SDK guard regression tests before iOS toolchain selection
- Ignore generated Python bytecode to prevent blocking server-runner fast-forward
- Integrate explicit production DB commands and opt-in migration checks into server runner
- Expose schema checksum readiness for migration-aware release gates
- Gate production client publishing on exact deployed schema manifest and community readiness
- Block client release when production schema is not ready
- Expose exact failing migration and sanitized PostgreSQL SQLSTATE
- Expose migration-aware API and web rollout runner commands
- Test production migration plan and checksum drift rejection
- Keep scheduled migration verification read-only when schema and grants already match
- Document protected migration configuration, plan approval and gated DigitalOcean rollout
- Correct server database dependency setup when local npm lockfile is stale
- Identify exact migration approval blocker without exposing database secrets
- Notify Android users of actual Google Play updates on app resume
- Notify iOS users when a newer public App Store version is listed
- Emit commit-bound web release manifest with deployed bundle
- Show update notifications in live Schoolday web app
- Style accessible nonblocking responsive update notice
- Extract deterministic update version validation
- Use tested update version comparator in web notification
- Test valid, stale, malformed and unknown-version update notices
- Document update notification behavior and publishing acceptance checks

### Features

- Add portable regression tests rejecting iOS 26.5 SDK artifacts
- Add approval-bound atomic production database migration and runtime permission manager
- Add guarded doctl rollout of migrated API before web app
- Add Google Play official update availability client
- Add web update notification based on live deployed release manifest

## schoolday-published/ios/01b2af96a5f65709bd51885f770c33cf7917f124 / schoolday-published/web/01b2af96a5f65709bd51885f770c33cf7917f124 / v0.0.204

Status: **published** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/01b2af96a5f65709bd51885f770c33cf7917f124)

Platform publishing markers: ios, web

### Updates

- Derive production web version directly from verified build checkout history
- Use actual source history for web release number; show commit rather than stale version
- Trace authenticated join arrival and completion to distinguish ingress timeouts
- Expose read-only live community database readiness without runtime credentials
- Compare direct DigitalOcean ingress and custom-domain session lookup; monitor community readiness

## schoolday-published/android/f956ede09d81cb05af0d87eb9240ee34f8a8e50e / schoolday-published/web/f956ede09d81cb05af0d87eb9240ee34f8a8e50e

Status: **tagged** · 11 commits · [Source](https://github.com/aidilazharo/schoolday/commit/f956ede09d81cb05af0d87eb9240ee34f8a8e50e)

Platform publishing markers: android, web

### Updates

- Bound community database lock waits and trace group transaction stages
- Return bounded JSON timeout with safe stage evidence for community joins
- Report sanitized group join timeout stage and duration from doctl logs
- Display uppercase institution names and institution-specific avatars
- Match institution discovery logos and uppercase names on native clients

## schoolday-published/web/537f520635aff4b72e82d474e822f19a1e941534 / v0.0.186

Status: **published** · 6 commits · [Source](https://github.com/aidilazharo/schoolday/commit/537f520635aff4b72e82d474e822f19a1e941534)

Platform publishing markers: web

### Updates

- Accept actual schoolday-app DigitalOcean app name while retaining source validation
- Avoid unavailable runtime log checks for static DigitalOcean sites
- Log safe diagnostic references for authenticated group-join failures
- Expose HTTP status and distinguish group creation from opening room errors
- Recognize community join failure diagnostics in DigitalOcean watchdog

### Fixes

- Repair public version variable even when encrypted and preserve current app spec

## schoolday-published/web/101fcdac288df05829d24092822e033f6f23f7e1 / v0.0.180

Status: **published** · 12 commits · [Source](https://github.com/aidilazharo/schoolday/commit/101fcdac288df05829d24092822e033f6f23f7e1)

Platform publishing markers: web

### Updates

- Require completed registration fields before requesting login code
- Reuse demo workspace navigation and icon patterns in live web app
- Apply demo monochrome conversation layout to production web UI
- Probe production API readiness and community join route in cloud watchdog
- Expose standalone API diagnostics in Schoolday server runner
- Inspect live DigitalOcean deployment commits and reconcile web version safely
- Report stale deployed sources and require commit-bound web version metadata
- Prevent stale version labels when DigitalOcean builds a different commit
- Include deployment version drift checks in existing DigitalOcean watchdog

### Features

- Add read-only community migration and runtime grant diagnostics

### Fixes

- Expose doctl deployment-check and deployment-fix runner commands

## schoolday-published/android/ef12fba5b5344b0ece58d1df0714cf9736d55bbf / schoolday-published/ios/ef12fba5b5344b0ece58d1df0714cf9736d55bbf

Status: **tagged** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/ef12fba5b5344b0ece58d1df0714cf9736d55bbf)

Platform publishing markers: android, ios

### Updates

- Separate Community navigation and clarify group availability
- Remove authenticated prototype wordmark

## schoolday-published/android/a0235cee7d6c1b3eb05b411b7f964fabd0386399 / schoolday-published/ios/a0235cee7d6c1b3eb05b411b7f964fabd0386399

Status: **tagged** · 6 commits · [Source](https://github.com/aidilazharo/schoolday/commit/a0235cee7d6c1b3eb05b411b7f964fabd0386399)

Platform publishing markers: android, ios

### Fixes

- Remove global wordmark and open joined chats directly; repair migration and sign-in checks
- Refresh activity balance on profile and test drawn games; fix Android source

### Updates

- Preserve Connect actions and cover joining a group in browser regression
- Bundle Malaysian school and university groups and show only joined communities
- Award 100 welcome activity points and add authenticated two-player tic-tac-toe
- Route authenticated game reads before legacy POST-only guard

## schoolday-published/android/ab974921d0630a259c0d801bc3681ae93577e6dd / schoolday-published/ios/ab974921d0630a259c0d801bc3681ae93577e6dd

Status: **tagged** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/ab974921d0630a259c0d801bc3681ae93577e6dd)

Platform publishing markers: android, ios

### Updates

- Share Schoolday publishing watchdog lock and receipts across server entry points
- Separate continuous web and native development builds from hourly publishing
- Expose community admin actions across clients and add PostgreSQL governance regression

### Features

- Add self-join institution chat groups and transactional five-admin governance

## schoolday-published/ios/0d9fd3d7df4cf8335de7cc8a763ef5acce2cce7f

Status: **tagged** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/0d9fd3d7df4cf8335de7cc8a763ef5acce2cce7f)

Platform publishing markers: ios

### Fixes

- Fix iOS institution directory SwiftUI compilation and retry state

### Features

- Enable platform-scoped Schoolday Codex backlog and isolated candidate CI
- Add gated private Spaces storage foundation and migration 004

### Updates

- Keep platform backlog regression valid after native tasks reach acceptance pending

## schoolday-published/android/b48a8ddc84e4513911bc521dd1f97f4ced6dd31b

Status: **tagged** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/b48a8ddc84e4513911bc521dd1f97f4ced6dd31b)

Platform publishing markers: android

### Features

- Add hourly serialized Android and iOS store listing synchronization
- Add Schoolday feature registry and implementation history

### Updates

- Keep verified Schoolday sessions signed in for 30 days securely
- Improve quick quiz answer cards and download image questions from API
- Simplify Schoolday sign-in and registration screens
- Restore demo navigation and add Malaysia institution directory API
- Harden Schoolday API build and production startup diagnostics

## schoolday-published/ios/69859e4da21376f638383d6257ca4caa55ef3429 / schoolday-published/web/69859e4da21376f638383d6257ca4caa55ef3429 / v0.0.143

Status: **published** · 108 commits · [Source](https://github.com/aidilazharo/schoolday/commit/69859e4da21376f638383d6257ca4caa55ef3429)

Platform publishing markers: ios, web

### Features

- Add bilingual Schoolday privacy and data deletion notice
- Add Bahasa Malaysia public website translation
- Add 中文 public website translation
- Add தமிழ் public website translation
- Add Bahasa Malaysia privacy policy route
- Add 中文 privacy policy route
- Add தமிழ் privacy policy route
- Add official store badge layout and app-style mobile icon navigation
- Add app-style mobile navigation and official download links (en)
- Add app-style mobile navigation (en)
- Add app-style mobile navigation and official download links (ms)
- Add app-style mobile navigation (ms)
- Add app-style mobile navigation and official download links (zh)
- Add app-style mobile navigation (zh)
- Add app-style mobile navigation and official download links (ta)
- Add app-style mobile navigation (ta)
- Add replay-safe non-monetary startup quiz ledger
- Add accessible startup quiz modal for web
- Add startup quiz sheet and learning points to iOS
- Add Android service readiness dot beside version with refresh
- Implement authenticated PostgreSQL encrypted message relay with membership and replay checks
- Add independent private messaging deployment gate
- Implement encrypted Android local Wi-Fi transport for paired contacts
- Implement iOS Bonjour encrypted LAN messaging compatible with Android
- Add authenticated conversation list for production chat workspace
- Add production institution rooms and explicit membership schema
- Add authenticated institution room lists and membership-checked group messaging
- Add read-only Schoolday DigitalOcean health and deployment diagnostics

### Updates

- Link privacy policy and account deletion from public homepage
- Refresh public website with centered messenger landing and responsive device preview
- Apply new messenger-inspired layout to en landing page
- Apply new messenger-inspired layout to ms landing page
- Apply new messenger-inspired layout to zh landing page
- Apply new messenger-inspired layout to ta landing page
- Unify en privacy language navigation and preserve deletion link
- Unify ms privacy language navigation and preserve deletion link
- Unify zh privacy language navigation and preserve deletion link
- Unify ta privacy language navigation and preserve deletion link
- Model the startup quiz attempts in PostgreSQL
- Expect both approved database migrations in CI
- Grade startup quizzes on the server with account-bound idempotent points
- Show quiz at launch and after sign-in on web
- Style startup quiz for mobile and desktop
- Show startup quiz dialog and authenticated learning points on Android
- Exercise startup quiz and skip in responsive browser tests
- Cover quiz point credits, debits, replay and skip in integration tests
- Expose sanitized database and authentication readiness in service status
- Show clickable three-state service health dot and retry authentication on web
- Style tiny health indicator next to web version
- Show tiny iOS service readiness dot left of version with retry
- Test sanitized service readiness and unavailable database status
- Route authenticated messaging through the production API
- Integrate foreground LAN delivery and cloud fallback in Android conversations
- Connect iOS private chat to foreground Bonjour delivery and cloud fallback
- Declare iOS local network permission and Bonjour service
- Test production encrypted relay authorization and replay safety
- Stop LAN on explicit service disablement while allowing network-loss fallback
- Bound Android LAN frame processing time
- Extend shared live-store schema for encrypted pending message envelopes
- Persist encrypted Android outbox with account and conversation isolation
- Retain Android pending encrypted messages across restarts
- Persist encrypted pending messages in iOS SQLite outbox
- Retain iOS pending encrypted messages across app restarts
- Persist account-scoped encrypted web message outbox
- Queue encrypted web messages durably and retry during synchronization
- Record production messaging implementation and remaining acceptance gates
- Document controlled messaging rollout and physical-device acceptance tests
- Report safe startup failure stages and add read-only runtime preflight
- Expose safe runtime configuration preflight command
- Test redacted startup diagnostics
- Ignore obsolete pilot values when explicit production settings supersede them
- Identify exact invalid service configuration field without logging values
- Cover stale pilot variables and exact origin validation
- Remove Study to Play preview from live production interface
- Restore responsive production chat workspace with real conversations and profile navigation
- Style full-width desktop chat list and responsive mobile conversation panel
- Test conversation list privacy, invitations and accepted chat state
- Exercise signed-in desktop and mobile chat layout with synthetic conversation data
- Remove persistent account-service disclaimer from live interface
- Model institution room authorization in PostgreSQL schema
- Include institution room migration in database CI
- Gate institution rooms independently until migration and verified memberships are ready
- Publish institution-room capability and check migration before enabling it
- Render real institution rooms with existing school logos and group message threads
- Make real school and university rooms the primary web chat list
- Apply original institution-logo and workspace selector styling
- Build native Android institution chat workspace using existing institution avatars
- Use institution chats as Android signed-in home with private and profile navigation
- Use SwiftUI institution room list and chat workspace with original logo and tablet design
- Test school and university room isolation, membership revocation and idempotent posts
- Keep room membership tables read-only for runtime role and check posting rights during insert
- Verify additive table and index migrations in Android local store
- Document controlled production institution room rollout and least privilege grants
- Extend responsive browser checks to real institution workspace and read-only rooms
- Expose Schoolday DigitalOcean diagnostics through server-runner cloud-check

### Fixes

- Resolve Android activity lifecycle through themed context wrappers
- Fix institution workspace native compile errors found in CI

## schoolday-published/android/a4433a74d3f48dcdc736335b6c260b1f56d32473 / schoolday-published/ios/a4433a74d3f48dcdc736335b6c260b1f56d32473 / schoolday-published/web/a4433a74d3f48dcdc736335b6c260b1f56d32473 / v0.0.35

Status: **published** · 7 commits · [Source](https://github.com/aidilazharo/schoolday/commit/a4433a74d3f48dcdc736335b6c260b1f56d32473)

Platform publishing markers: android, ios, web

### Features

- Add standalone App Platform API runtime and PostgreSQL readiness checks
- Enable public Schoolday account registration without email allowlisting

### Fixes

- Fix PostgreSQL 18 regression and add guarded Brevo account pilot
- Separate production service controls and fix browser authentication availability

### Updates

- Correct PostgreSQL duplicate-ledger regression SQL quoting
- Use Schoolday customer service email for Brevo OTP sender
- Apply production capability gates to native Schoolday clients

## schoolday-published/android/7b4a50466f58977ec96378bce233c12d7270ad10 / schoolday-published/ios/7b4a50466f58977ec96378bce233c12d7270ad10 / schoolday-published/web/7b4a50466f58977ec96378bce233c12d7270ad10 / v0.0.28

Status: **published** · 3 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7b4a50466f58977ec96378bce233c12d7270ad10)

Platform publishing markers: android, ios, web

### Features

- Enable automatic implementation of eligible Schoolday backlog tasks

### Updates

- Rename website to apps/web and web client to apps/app

### Fixes

- Fix standalone App Platform web build with local transparent logo generation

## schoolday-published/web/897c13568a85310bf7d1bd9e6973e98aec4becb9 / v0.0.25

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/897c13568a85310bf7d1bd9e6973e98aec4becb9)

Platform publishing markers: web

### Features

- Add versioned database contracts and safe cross-platform migration checks
- Add free offline Study to Play quiz preview and native control readiness gates

## schoolday-published/web/c8b3f54abe2b56a272eeca7fb2fa1c68a5e987c3 / v0.0.23

Status: **published** · 5 commits · [Source](https://github.com/aidilazharo/schoolday/commit/c8b3f54abe2b56a272eeca7fb2fa1c68a5e987c3)

Platform publishing markers: web

### Features

- Add email-code account registration and encrypted private messaging pilot
- Add Schoolday public website and separate app and API domain hosting
- Add points catalog, verified Stripe test wallet and native billing roadmap

### Updates

- Fit secondary menus to content and refresh Schoolday launcher branding
- Schedule hourly publishing and add overdue release watchdog

## v0.0.18

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7ae383a969f40e8188354d93934de126807127b4)

### Updates

- Declare current iOS encryption export compliance

## v0.0.17

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/c42376644339e1a42d14051f865b7c5ebe33bad7)

### Updates

- Declare iPad orientations and validate signed archive metadata

## v0.0.16

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/10cd197bd5f0fbc002c71a2c3e1419b18ea4eb27)

### Updates

- Configure signed iOS builds and TestFlight upload workflow

## v0.0.15

Status: **published** · 2 commits · [Source](https://github.com/aidilazharo/schoolday/commit/7d70177c63fa708b713873a3d83e260bf0ddf75e)

### Updates

- Initialize Android SDK tools before installing API 36
- Reuse preinstalled Android SDK manager and avoid obsolete tools package

## v0.0.13

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/f6349fadb67a49bca39fbb67b5d24ab44e1d5883)

### Updates

- Configure signed Android releases and internal Play publishing

## v0.0.12

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/75f085534dc925372b997cad2e4244f5b8b701f6)

### Features

- Add executable Schoolday web server runner

## v0.0.11

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/076953155d52c8bac368804eddd36c3cf18d23f9)

### Updates

- Remove empty space between mobile submenu and footer

## v0.0.10

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/2774f53cd7f8b98b928452083389c6e731cc5a07)

### Features

- Add release implementation backlog and public technical bug intake

## v0.0.9

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/e67ec2c3e0a8dd3c8a9ba3d72f76d74c2331bfeb)

### Updates

- Prepare scoped first-release web pilot and DigitalOcean deployment

## v0.0.8

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/b9f721d2d955ce99774d6514a44d254506bd7c13)

### Updates

- Audit engine architecture and add web and native benchmark games

## v0.0.7

Status: **published** · 4 commits · [Source](https://github.com/aidilazharo/schoolday/commit/78619d880e027700ffaa18600368e713e1e3df41)

### Features

- Implement institution groups, paid likes, permanent support and five-member timed bans
- Add standalone offline quiz and points policy API
- Add WebRTC call lab and private two-peer WebSocket signalling
- Add Connect games with WebGL campus and private multiplayer rooms

## v0.0.3

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/aa98d1e403fea33d521b17cd4a636ab3454039b1)

### Updates

- Embed transparent Base64 institution logos on every client

## v0.0.2

Status: **published** · 1 commits · [Source](https://github.com/aidilazharo/schoolday/commit/0cb532ab224aa93af508f6e0603b636ac9fe7b64)

### Updates

- Refresh Schoolday monochrome UI with searchable chats and compact profiles

## v0.0.1

Status: **published** · 43 commits · [Source](https://github.com/aidilazharo/schoolday/commit/3e697f28ca7a04c31ef9e2105c3aaccd22e3f5f7)

### Updates

- Initial commit
- Initialize native iOS Android and React web monorepo with Pages CI
- Adapt Schoolday layouts to phone tablet and desktop widths
- Restore monochrome Schoolday branding and responsive web navigation
- Localize Schoolday in Malay English Chinese and Tamil
- Move country and language settings into account-specific profiles
- Require full registered names and constrain nicknames to existing name parts
- Remove signed-in identity banner from chat lists
- Merge posts and chat messages into one local Space timeline with sample content
- Remember signed-in local account until logout and preserve sample reactions
- Unify message reactions and threads and keep chat visible beside profile
- Align chat bubbles to full conversation pane edges on all devices
- Remove redundant Chats heading from conversation list
- Use dedicated adaptive workspaces with staff quiz certificate and event drafts
- Group education modules with left record previews and quiz unlock mockup
- Use existing Quiz bank for parent-configured timed recreational access demo
- Audit and improve responsive layouts, rotation state, touch targets and iPad printing
- Move advanced tools into adaptive right workspace toolbar and simplify native navigation
- Align split workspace headers, simplify navigation and add adult university sample
- Replace mobile module tile grid with compact bottom sheet selector
- Keep mobile footer accessible while module picker is open
- Consolidate navigation into contextual destinations and restore iOS app icon
- Simplify family and group settings, preview avatar choice and compact chat messages
- Scope family and attendance policies, add consent-pending adult family demo
- Adapt module visibility and content to active education context across platforms
- Localize education-specific navigation labels and restrict unknown-age menus
- Consolidate family dashboard and add end-to-end workflow checks

### Features

- Add SQLite accounts role memberships and sample login across all clients
- Implement space walls with SQLite posts comments reactions and opening points
- Add native family wallet quiz avatar and printable QR identity screens
- Add accessible two-tier icon navigation with universal education labels
- Add responsive group settings, scoped member directory and governance previews
- Add normalized institution logos to school and university chat groups
- Add explicit educational contexts and age-appropriate sample accounts
- Add local adult consent and minor safeguards across clients
- Implement role-scoped local calendar and RSVP across clients

### Fixes

- Add worldwide country selection and repair Swift login compilation
- Add shared transactional family features and web screens; fix timeline SQL
- Fix Android mobile picker height scope in nested layout
- Fix Android group settings width receiver scope
- Add adaptive context tests and fix Swift family compiler complexity
- Repair unified timeline migration across platforms and track remaining work
- Start Schoolday versioned releases at v0.0.1 and repair family selector

# Schoolday mobile testing manager

The Mobile testing manager workflow shares the existing platform release concurrency groups.
Changes to the manager trigger credential-free unit tests. Hourly runs inspect only; no hourly promotion or native build. A successful native release
workflow can reconcile an explicitly approved build when SCHOOLDAY_AUTO_TEST_PROMOTION=true.
Manual dispatch defaults to read-only. No production track or App Store release endpoint is used.
Inspect the actual platform jobs, not just the workflow conclusion.

## Set up
- Keep the existing four store API secrets. No new authentication keys are needed.
- In Play Console, create/configure the default closed (alpha) and open (beta) tracks.
  Google account eligibility, countries, email lists, and production access remain console tasks.
  Google Groups can be added using optional secret SCHOOLDAY_GOOGLE_TESTER_GROUPS_JSON
  (JSON object mapping internal and/or alpha to arrays of group email addresses).
- Create named TestFlight groups Schoolday Internal and Schoolday Public Beta; configure beta review
  contact, demo access, export compliance and What to Test in the console. Existing eligible app
  beta tester IDs can be added using optional JSON-array secrets
  SCHOOLDAY_IOS_INTERNAL_TESTER_IDS_JSON and SCHOOLDAY_IOS_EXTERNAL_TESTER_IDS_JSON.
  Invitations of new users, removal and email-list management remain console tasks.
- Set SCHOOLDAY_AUTO_TEST_PROMOTION=true only after tests and explicit human build acceptance.
  Set SCHOOLDAY_ANDROID_APPROVED_VERSION_CODE and SCHOOLDAY_IOS_APPROVED_BUILD_NUMBER to the
  exact accepted store versions. A successful workflow alone is not proof of user testing.
- Enable GOOGLE_PLAY_CLOSED_ENABLED, GOOGLE_PLAY_OPEN_ENABLED, IOS_EXTERNAL_TESTFLIGHT_ENABLED,
  IOS_TESTFLIGHT_PUBLIC_LINK_ENABLED individually as appropriate. Set SCHOOLDAY_AUTO_BETA_REVIEW=true
  only when review information is correct and submission is authorized.
- Optional iOS group names: SCHOOLDAY_IOS_INTERNAL_GROUP, SCHOOLDAY_IOS_EXTERNAL_GROUP.
  Public tester limit SCHOOLDAY_IOS_PUBLIC_TESTER_LIMIT defaults to 100.

## Run
    gh workflow run mobile-testing.yml --ref main -f platform=both -f apply=false
    gh workflow run mobile-testing.yml --ref main -f platform=android -f apply=true
    gh workflow run mobile-testing.yml --ref main -f platform=ios -f apply=true

Android open promotion requires that the exact build was already completed in the closed track
before the edit started. Enable closed first, verify actual testing and review, then enable open.
Google review/managed publishing and first-time open eligibility cannot be bypassed. Existing
draft/staged releases and newer target builds cause a block. Google groups are additive.
Read-only iOS monitoring includes internal and external build states. Apple processing, export compliance and review must clear before external distribution.
A public link can be enabled only after the approved build is externally ready. Existing public
links and tester membership are not automatically removed. Retry explicitly after processing
or review completes. Scheduled monitoring never changes releases, groups or links.

The implementation uses fake/unit tests for promotion guards. Live credentials, review
eligibility, tester membership and real public access need verification in the store consoles.
No secrets or tester email addresses are printed. Do not commit credentials or tester data.

## 24-hour TestFlight retention (optional)
Set SCHOOLDAY_AUTO_EXPIRE_OLD_TEST_BUILDS=true to enable hourly expiry of eligible superseded builds. The approved iOS build number must identify the latest valid replacement, which must be available to internal groups and, when enabled, external groups. Old builds must be uploaded at least 24 hours ago. The manager preserves App Store-linked builds, individual tester assignments, builds under review, and builds without verified replacement group coverage. A maximum of 20 builds is expired per run. Expiry stops beta access, not build history deletion. Without the flag, all existing hourly monitoring remains read-only. Manual cleanup: gh workflow run mobile-testing.yml --ref main -f platform=ios -f cleanup=true -f apply=false. Google tracks already replace old releases when a new approved release is promoted; uploaded AAB history is retained and no production track is changed. Automatic build approval is not part of this retention change.

## Automatic build detection and recovery
SCHOOLDAY_AUTO_DETECT_BUILD=true selects the highest versioned successful publication marker on main (not the newest arbitrary uploaded binary). The store must independently confirm the selected Android internal version or iOS processed/valid build. With SCHOOLDAY_AUTO_TEST_PROMOTION=true, release completion triggers reconciliation. With SCHOOLDAY_AUTO_RELEASE_RECOVERY=true, hourly scheduled runs also reconcile pending testing operations; no new builds are dispatched. Processing and review delays are retried on later runs, and expiry remains gated by verified replacement availability. Manual read-only dispatch remains read-only. In automatic mode Android open testing still needs SCHOOLDAY_ANDROID_APPROVED_VERSION_CODE to match the detected build and a previously completed closed release. iOS external review and link remain separately opt-in. SCHOOLDAY_AUTO_PRODUCTION_RELEASE=true is rejected; no production release is ever performed. This section supersedes earlier manual-build-only and read-only-schedule descriptions when the new flags are enabled. Automated promotion is not a substitute for tester feedback or human acceptance. Google account eligibility, console review, Apple review, and permissions remain external gates.

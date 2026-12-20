# First release: v0.1.0 target
Status: fictional-data-only web pilot, not a production release or a change to native version numbering.

## Scope and release gates
| Capability | Current state / required exit criteria |
| --- | --- |
| Identity and profiles | Local sample accounts; implement verified registration, recovery, revocation and institution-scoped multi-role authorization. |
| Institution and family | Local seeded contexts; implement verified enrolment, guardian consent, multiple institutions and audited changes. |
| Messaging and wall | Local SQLite demo only; implement authenticated cross-device delivery, attachments, encryption, retries and sync. |
| Quizzes | Local questions and separate signed JSON API; implement verified downloads, offline progress and server validation. |
| Points | Local non-monetary simulation; implement authoritative server ledger, daily limits, replay protection and abuse controls. No offline transfers. |
| Safety and notifications | Implement reporting, blocking, institutional oversight, account deletion, appropriate minor communication rules and push notifications. |
| Deployment | Test Android, iOS and web on real devices; complete security, privacy and store review before real students. |

Pilot mode preserves the existing five-category shell and age/role filters, hides games, calls, mesh, kiosk, support escrow and community ban voting, and defers advanced education/admin screens. Other previews remain explicitly labeled. Development builds retain experiments. UI hiding is not authorization; local records and demo credentials remain. Do not enter real data. Native clients still use the existing development feature catalog.

Deferred: group governance elections, FFMSP, real offline point transfers, LoRa hardware, multiplayer games, audio/video calls, full LMS and device lockdown.

## Native production scope regression (SD-024)

`python3 scripts/test-native-pilot-scope.py` runs in Release scheduler CI. It
checks that Android's only exported launcher and iOS's main window enter the
live workspace, not the retained local demo. It scans native sources outside the
explicit demo carriers for demo route references, peer-penalty controls, support
escrow and device enforcement calls. It intentionally permits authorized room
polls and administrator governance. Android's older demo functions below the
private demo entry remain intentionally outside that Activity check.

For a local review of extracted Android APK manifest XML, pass
`--android-manifest /path/to/manifest.xml --android-variant release` to the
same checker. This optional check rejects the debug World preview and its
aliases in release manifests. With `--android-variant debug`, the preview
may be present only as a private activity with no intent filters or aliases.
It does not change the publish workflow or replace testing a packaged build.

This is a source regression guard, not a full parity audit or automated
navigation through the native builds. No release behavior, authorization
policy, or running deployment is changed by this check.

For a broader **local source review**, run
`python3 scripts/native_pilot_source_audit.py`. It covers Android main and
release Java/Kotlin source roots and the iOS app, shared Live Activity code,
widget and notification service source roots described by the checked-in
project definitions. It checks for known source-text markers, with
legacy demo exemptions only for exact paths. This opt-in inventory is not part of any workflow and does not verify
merged APK/IPA artifacts, native navigation or release eligibility.

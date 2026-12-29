# Android Play release
1. Ensure the five existing repository secrets are configured and the Google Play Developer API is enabled. Grant the service account access to this app and testing tracks only; do not grant production publishing.
2. Open Actions > Android signed release and download the schoolday-android-signed artifact after a successful main build. Extract its AAB. Upload it manually to Google Play Console > Testing > Internal testing, complete Play App Signing and tester configuration, and roll out the internal release. Use fictional data only.
3. In repository Settings > Secrets and variables > Actions > Variables, create GOOGLE_PLAY_INTERNAL_ENABLED=true only after the manual first release. Subsequent main pushes build and upload automatically. A skipped publish is expected before enabling this variable.
4. Build numbers use the existing first-parent release count; do not rewrite main history or upload larger arbitrary version codes manually. Retrying a completed internal release does not republish it. Keep the upload key backed up offline.
5. On the Linux server, after syncing main, run bash scripts/server-runner.sh release to request a missing workflow. Existing workflows are not duplicated by this mode; rerun failed jobs in Actions after diagnosis. Existing dev and pilot modes are unchanged. The external run repository currently does not call this mode; add it to the server scheduler if desired.
6. Production is deliberately manual: no production API path is provided. In Play Console, a human with production permission must select and promote the tested bundle, satisfy closed testing/access, privacy, safety and other policies, and submit for review. Do not promote the fictional-data prototype until production authentication, encryption and authorization are implemented and verified.
7. Failure reporting creates or updates an issue with the Actions run link, not raw credential-bearing logs. Signed AABs are retained as workflow artifacts for 30 days. No secrets or signing files belong in source control.

### Release crash diagnostics and R8

Release builds enable R8 code/resource optimization and package native symbol
tables where the dependency provides them. The signed AAB is checked against
the same build's mapping output before publication. CI also installs a
release-mode APK signed only with a disposable fixture key and exercises the
login/registration UI without a configured API. The normal debug regression
remains in place.

Use the exact archived AAB for a version's mapping; never upload mappings or
ELF symbols from a rebuilt/different artifact. Native libraries already stripped
by upstream dependencies may not yield symbol tables. The metadata check
reports missing coverage without inventing symbols or bypassing other release
safeguards. Confirm warnings on the newly published version in Play Console.

Version 0.0.460 (code 460) was inspected from its original signed GitHub
Actions artifact, with the recorded artifact checksum verified. Its only
native library is AndroidX `graphics-path:1.0.1` for four ABIs. All four
packaged ELF build IDs match the checksum-verified Google Maven AAR, and
that upstream AAR already lacks the symbol tables. The current stable
`graphics-path:1.1.0` AAR likewise has no symbol tables or separate symbol
files. Upgrading solely to remove this warning would not resolve it. Keep
the automatic symbol configuration and diagnostic check; wait for matching
upstream symbols rather than manufacturing or reusing symbols from
another build.

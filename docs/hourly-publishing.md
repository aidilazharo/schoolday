# Commit-triggered publishing (replaces hourly publishing)

Pushes to main automatically start Web test and Pages, Android signed release and iOS signed release. The platform-specific source change gate compares against each platform's last successful publication marker. Documentation-only or unrelated changes skip building if nothing remains unpublished. Existing tests, production schema checks, signing, store enable switches and version allocation are unchanged. Google Play internal testing and TestFlight remain the configured automatic store targets; public store approval is separate.

The central runner and scripts/check-publishing.sh are read-only status monitors. No clock-based workflow dispatch or automatic hourly retry remains. A failed run can be retried explicitly in GitHub Actions after its blocker is resolved, or a subsequent main push starts a fresh check. The release-recover mode verifies database/API recovery and reports publishing status; it does not dispatch releases. The optional local domain artifact synchronization remains separate and only installs a new verified publication marker, never rebuilds or republishes the same revision.

The numbered GitHub development release checks both Web and Native development completion events, with exact current-main and verified deploy checks. Versions advance on successful publication markers only. Existing markers must be preserved.

Run bash scripts/test-publishing-schedule.sh to test the change gate, version allocation, workflow triggers and read-only monitoring.

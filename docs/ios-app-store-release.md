# Schoolday iOS release
- Create the iOS App Store Connect app record for com.schoolday.aidilazhar. Its App Store distribution provisioning profile must match the exported Apple Distribution certificate and Apple team.
- Configure APPLE_CERTIFICATE_BASE64, APPLE_CERTIFICATE_PASSWORD, APPLE_PROVISIONING_PROFILE_BASE64, APPLE_TEAM_ID, APP_STORE_CONNECT_KEY_ID, APP_STORE_CONNECT_ISSUER_ID and APP_STORE_CONNECT_PRIVATE_KEY (raw p8 contents) as repository Actions secrets.
- Hourly source-change checks trigger iOS signed release on macOS 26: simulator tests, archive, export and 30-day signed IPA artifact. Build numbers come from scripts/release-version.sh. Do not rewrite main or reuse a successfully uploaded build number.
- After the first signed build passes, set Actions repository variable IOS_TESTFLIGHT_ENABLED=true and manually dispatch publish-ios.yml on main. Future hourly checks upload only changed source. If a build number has already been uploaded, do not rerun upload; inspect App Store Connect instead. Upload acceptance does not mean Apple has processed or approved the build.
- In App Store Connect, complete export compliance truthfully, select TestFlight internal testers and the processed build, and enable automatic distribution for the internal group if desired. Never use real student data in this prototype.
- Public production release is not automated. Only a human can submit for review and release after production safety and privacy requirements are satisfied.
- Ubuntu can request a missing workflow after pulling main: bash scripts/server-runner.sh release-ios. See [hourly publishing](hourly-publishing.md).
- Failure issues link to masked Actions logs. Never post certificates, keys or provisioning profile contents.

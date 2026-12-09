# Hourly publication and server watchdog

GitHub Pages, Google Play internal testing and TestFlight run publication checks every hour at minute zero (UTC and Malaysia time). GitHub may queue scheduled runs. Pushes no longer initiate publishing. CI tests can still run on push.

Each platform checks its relevant source/build inputs against its own last successful publication marker. Unchanged code, documentation-only and schedule-only commits skip building and publishing. Failed releases are eligible for retry. Native API URL and existing store switches are required; public production releases remain manual. GitHub Pages is the automated web target; DigitalOcean deployment on push is disabled in the repository spec (apply the spec separately if an existing app uses it).

The initial verified baselines are web 5196d7f and native 7ae383a (0.0.18). Successful publishing jobs create lightweight tags schoolday-published/<platform>/<commit-sha>. Preserve these tags and main history. If store upload succeeds but writing a marker fails, inspect the store before retrying; Apple may reject duplicate build numbers. Version numbering remains commit-derived, so batches can skip version numbers.

Run the finite watchdog from Ubuntu every five minutes: bash scripts/server-runner.sh release-check. With no arguments this is also the default; use dev or pilot explicitly to start a local web server. The watchdog reads actual server time, queries the latest Actions run creation times independently for each platform, skips active runs, and dispatches only when the latest publishing/check run is older than 3600 seconds (or absent). A local lock and last-dispatch receipt prevent duplicate requests. The workflow itself enforces source-change checks. Manual workflow dispatch obeys the same gate. If Actions cannot be queried, fail closed and retry on a later invocation.

GitHub CLI authentication with Actions write access is required on Ubuntu. No new secrets are needed. The watchdog never builds locally or starts a persistent server. Do not configure duplicate cron jobs if the central launcher already invokes this check.

The authenticated web app is published to schoolday.my domain hosting by the enabled server-side artifact installer. GitHub Pages serves the public landing page mirror. See [domain deployment](domain-deployment.md).

## Independent server watchdog

The central `aidilazharo/run` launcher checks Web, Android and iOS publishing before acquiring ATGV build or launcher locks. `bash /root/run/run.sh --schoolday-publishing` checks only remote publishing. Both the central and repository watchdogs share `$HOME/.schoolday-publishing/` dispatch receipts and an exclusive lock when run under the same account. Existing hourly schedules and source-change gates are unchanged; queued or active workflows are never duplicated. For runner status inspect Actions job logs; self-hosted runners are visible under Settings > Actions > Runners. GitHub-hosted macOS availability is confirmed by the actual iOS job starting, not by the self-hosted runner inventory.

## 24-hour development and hourly publishing

Every main revision triggers credential-free Web development checks and Android/iOS native build and unit-test checks. The server checks for missing current-main CI and repairs actual source/test failures without waiting for an hourly release. Web and Android use Ubuntu; iOS uses macOS with Xcode. Development workflows do not publish to stores or Pages. Signed store release builds and deployment remain in the hourly publishing workflows, with existing source-change gates. The numbered development release is triggered only after the hourly Web publishing workflow and still requires successful exact-SHA native CI. Manual publishing dispatch remains available for maintenance.

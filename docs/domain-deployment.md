# schoolday.my domain deployment
Three independent HTTPS origins:
- schoolday.my — public one-page site in apps/web. No account data or analytics.
- app.schoolday.my — compiled web client in apps/app; only approved adults may register during the pilot.
- api.schoolday.my — persistent messaging/account service, with optional signed public quiz and policy content.

## DNS and hosting
Use an Ubuntu/DigitalOcean host with a public IP, Docker and Docker Compose v2. In the DNS provider create A records @, app and api, all pointing to that host's actual public IPv4 address. Use AAAA only if IPv6 is actually configured. Do not change existing mail MX/TXT records. Check for existing web services on ports 80/443; do not stop or overwrite them. This Compose deployment expects a dedicated gateway on those ports. If another gateway already owns them, integrate these three virtual hosts there instead. Caddy obtains and renews public TLS certificates when DNS is correct and ports 80/443 are reachable.

## Install
From the synchronized repository root, on the host:
1. Create directories: sudo install -d -m 755 /srv/schoolday /srv/schoolday/releases /srv/schoolday/content; sudo install -d -m 700 /etc/schoolday
2. Create /etc/schoolday/messaging.env with mode 600. Follow account-messaging-pilot.md for the stable 32-byte hex secret, verified Resend sender/key, and explicit adult allowlist. Keep SCHOOLDAY_PILOT_ENABLED=false until review and successful test setup. The origin is set to https://app.schoolday.my in Compose; do not use wildcard private API CORS.
3. docker volume create schoolday-messaging-data (reuse the existing volume if migrating; back up and stop old messaging container before starting a replacement; never run two instances writing the same database).
4. docker compose -f deploy/compose.domains.yml config --quiet
5. docker compose -f deploy/compose.domains.yml up -d --build
6. Verify https://api.schoolday.my/health; only set SCHOOLDAY_PILOT_ENABLED=true after approving adult testers and verifying email/privacy/security setup.
7. Set GitHub repository Actions variable SCHOOLDAY_API_URL to https://api.schoolday.my after verifying the endpoint, with the existing independent Android/iOS publication flags. Do not send real NRICs or keys to the GitHub Pages mirror.
8. Enable server-side artifact install: sudo touch /srv/schoolday/.deploy-enabled. From the repo run bash scripts/server-runner.sh release-check. After a successful hourly web workflow, the same watchdog installs the domain artifact on the next server invocation. Manual install: bash scripts/server-runner.sh deploy-domains. The public and app directories switch together through an atomic current symlink. Existing assets are retained in release folders; periodically prune old releases manually after confirming rollback is no longer needed.
9. Verify curl -fsS https://schoolday.my/ and curl -fsS https://app.schoolday.my/. If no verified artifact exists, wait for the next hourly workflow (or explicitly dispatch deploy-web.yml). No-change checks do not rebuild.
10. To serve public quiz/points JSON on api.schoolday.my, generate signed content using apps/api/scripts/build-content.mjs --production and a securely supplied CONTENT_SIGNING_KEY_PEM. Copy the complete generated public/ directory contents (v1/...) into /srv/schoolday/content; never deploy unsigned production content or the signing key. Until this is configured these routes return 404. Existing Cloudflare deployment is unaffected.

API container updates are explicit: after reviewing relevant changes run docker compose -f deploy/compose.domains.yml up -d --build messaging. Keep persistent data and stable secrets; do not run docker compose down -v. The hourly web release does not automatically restart API or migrate its database. GitHub Pages is a public landing-page mirror; the real authenticated web app is on app.schoolday.my. Store builds still use independent publishing switches and are not production releases.

For the test-only wallet, follow [points and payments](points-payments.md). Restart the messaging container and reload Caddy after configuring Stripe test secrets; never commit credentials.

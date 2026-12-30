#!/usr/bin/env bash
set -euo pipefail
src="$(cd "$(dirname "$0")/.." && pwd)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git config user.email test@example.invalid
git config user.name Test
mkdir -p apps/{app,web,android,ios} shared scripts
cp "$src/scripts/check-publishing.sh" scripts/
echo a > apps/app/source
git add .; git commit -qm baseline
baseline=$(git rev-parse HEAD)
check(){ local out; out=$(GITHUB_OUTPUT=/dev/stdout bash "$src/scripts/release-change.sh" "$1" "$baseline"); grep -qx "changed=$2" <<< "$out"; }
check web false
echo docs > README.md; git add .; git commit -qm docs
check web false
echo b > apps/app/source; git add .; git commit -qm web
check web true
check android false
git tag "schoolday-published/web/$(git rev-parse HEAD)"
check web false
echo c > shared/common; git add .; git commit -qm shared
check web true; check android true; check ios true
# Version allocation must not depend on repair commits.
mkdir -p scripts
cp "$src/scripts/release-version.sh" scripts/
version(){ bash scripts/release-version.sh "$1" "$baseline"; }
# Web has one legacy successful marker two commits after baseline.
[[ "$(version web)" == 0.0.3 ]]
[[ "$(version android)" == 0.0.1 ]]
git commit --allow-empty -qm failed-publishing-repair
[[ "$(version web)" == 0.0.3 ]]
[[ "$(version android)" == 0.0.1 ]]
git tag "schoolday-published/android/v0.0.1/$(git rev-parse HEAD)"
[[ "$(version android)" == 0.0.1 ]]
git commit --allow-empty -qm next-candidate
[[ "$(version android)" == 0.0.2 ]]
[[ "$(version web)" == 0.0.3 ]]
[[ "$(version ios)" == 0.0.1 ]]
# A signed Apple build receipt alone is not a successful publication.
# It cannot advance the marketing version or suppress a required release.
ios_head=$(git rev-parse HEAD)
git tag "schoolday-ios-build/v0.0.1/build-1001.1/$ios_head"
[[ "$(version ios)" == 0.0.1 ]]
check ios true
git tag "schoolday-published/ios/v0.0.1/$ios_head"
[[ "$(version ios)" == 0.0.1 ]]
check ios false
git commit --allow-empty -qm next-ios-candidate
[[ "$(version ios)" == 0.0.2 ]]
check ios false
# Version notes are bundled by all three clients; changing only the public
# description catalogue must still trigger each platform's next release.
for platform in web android ios; do git tag "schoolday-published/$platform/notes-test/$(git rev-parse HEAD)"; done
for platform in web android ios; do check "$platform" false; done
printf 'SD-011\tEncrypted local storage improvements.\n' > scripts/public-task-release-notes.tsv
git add scripts/public-task-release-notes.tsv; git commit -qm "Public version note descriptions"
for platform in web android ios; do check "$platform" true; done
# A change to the receipt writer itself must trigger iOS publication.
for platform in web android ios; do git tag "schoolday-published/$platform/receipt-writer-test/$(git rev-parse HEAD)"; done
printf 'fixture receipt writer\n' > scripts/record-ios-publication.sh
git add scripts/record-ios-publication.sh; git commit -qm "Exact Apple build receipt writer"
check ios true; check web false; check android false
mkdir bin
cat > bin/gh <<'MOCK'
#!/usr/bin/env bash
set -eu
if [[ "$1 $2" == "run list" ]]; then
  case "$*" in
    *deploy-web.yml*) printf '[{"status":"completed","createdAt":"2000-01-01T00:00:00Z","databaseId":101,"conclusion":"success"}]' ;;
    *publish-android.yml*) printf '[{"status":"in_progress","createdAt":"2000-01-01T00:00:00Z","databaseId":102}]' ;;
    *publish-ios.yml*) printf '[{"status":"completed","createdAt":"%s","databaseId":103,"conclusion":"success"}]' "$(date -u +%FT%TZ)" ;;
  esac
elif [[ "$1 $2" == "run view" ]]; then
  [[ "$3" =~ ^10[123]$ ]]
  printf '{"jobs":[{"name":"build","status":"completed","conclusion":"skipped"},{"name":"publish","status":"completed","conclusion":"skipped"}]}'
elif [[ "$1 $2" == "workflow run" ]]; then
  echo "$3" >> "$MOCK_DISPATCHES"
else exit 1; fi
MOCK
chmod +x bin/gh
mkdir -m 700 "$tmp/watchdog-home"
export HOME="$tmp/watchdog-home" PATH="$tmp/bin:$PATH" MOCK_DISPATCHES="$tmp/dispatches"
report=$(bash scripts/check-publishing.sh all 2>&1)
printf '%s\n' "$report"
grep -Fq 'run 102:' <<< "$report"
grep -Fq 'publish: completed / skipped' <<< "$report"
bash scripts/check-publishing.sh all
[[ ! -e "$MOCK_DISPATCHES" ]]
for workflow in deploy-web.yml publish-android.yml publish-ios.yml; do
  grep -Fq "    branches: [main]" "$src/.github/workflows/$workflow"
  grep -q "^  push:" "$src/.github/workflows/$workflow"
  ! grep -Eq "^  schedule:|^[[:space:]]+- cron:" "$src/.github/workflows/$workflow"
done
echo "Commit-triggered release change gate and read-only watchdog tests passed"

# godo serializes false deploy_on_push as an omitted key. Preserve strict source
# validation while accepting that representation and rejecting true/malformed values.
python3 - "$src/scripts/deploy-migrated.py" <<'PY'
import importlib.util, sys
spec=importlib.util.spec_from_file_location("deployment_guard",sys.argv[1])
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
for github,expected in [({},True),({"deploy_on_push":False},True),({"deploy_on_push":True},False),({"deploy_on_push":None},False),({"deploy_on_push":"false"},False),({"deploy_on_push":0},False),(None,False)]:
    assert module.autodeploy_disabled({"github":github}) is expected
assert not module.autodeploy_disabled(None)
assert not module.autodeploy_disabled({})
print("DigitalOcean Autodeploy guard tests passed")
PY

# Exercise the actual runner in an isolated fixture; no database, cloud or secrets.
runner_fixture="$tmp/runner-fixture"
mkdir -p "$runner_fixture/scripts" "$runner_fixture/apps/api/node_modules/pg" "$runner_fixture/bin"
cp "$src/scripts/server-runner.sh" "$runner_fixture/scripts/"
touch "$runner_fixture/apps/api/node_modules/pg/package.json"
bash -n "$runner_fixture/scripts/server-runner.sh"
bash "$runner_fixture/scripts/server-runner.sh" --help | grep -q 'db-self-check'
cat > "$runner_fixture/bin/node" <<'MOCK'
#!/usr/bin/env bash
set -eu
echo "db:$2" >> "$RUNNER_TRACE"
case "$2" in
 auto) exit "${MOCK_AUTO_RC:-0}" ;;
 verify) exit "${MOCK_VERIFY_RC:-0}" ;;
 check) exit 0 ;;
 *) exit 99 ;;
esac
MOCK
cat > "$runner_fixture/bin/python3" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "${1##*/}" in
 check-main-ci.py) exit "${MOCK_MAIN_CI_RC:-0}" ;;
 check-production-schema.py)
   echo gate >> "$RUNNER_TRACE"
   if [[ "$MOCK_GATE" == PASS ]] || { [[ "${MOCK_RECOVER:-no}" == yes ]] && grep -qx deploy "$RUNNER_TRACE"; }; then
     echo 'Schoolday production schema: PASS'; exit 0
   fi
   echo "Schoolday production schema: $MOCK_GATE"; exit 1 ;;
 deploy-migrated.py) echo deploy >> "$RUNNER_TRACE"; exit "${MOCK_DEPLOY_RC:-0}" ;;
 retry-schema-publications.py) echo retry >> "$RUNNER_TRACE"; exit "${MOCK_RETRY_RC:-0}" ;;
 check-digitalocean.py) echo cloud >> "$RUNNER_TRACE"; exit 0 ;;
 *) exit 99 ;;
esac
MOCK
chmod +x "$runner_fixture/bin/node" "$runner_fixture/bin/python3"
export RUNNER_TRACE="$tmp/runner-trace"
runner_case(){
 local expected=$1 gate=$2 auto=$3 verify=$4 recover=$5 mode=$6 result=0
 : > "$RUNNER_TRACE"
 PATH="$runner_fixture/bin:$PATH" SCHOOLDAY_MIGRATION_DATABASE_URL=synthetic MOCK_GATE="$gate" MOCK_AUTO_RC="$auto" MOCK_VERIFY_RC="$verify" MOCK_RECOVER="$recover" bash "$runner_fixture/scripts/server-runner.sh" "$mode" || result=$?
 [[ "$result" == "$expected" ]]
}
MOCK_MAIN_CI_RC=1 runner_case 1 PASS 0 0 no db-self-check
! grep -Eq "^db:|^deploy$|^retry$" "$RUNNER_TRACE"
runner_case 0 PASS 0 0 no db-self-check
[[ "$(cat "$RUNNER_TRACE")" == $'db:auto\ngate\ndeploy\nretry' ]]
MOCK_DEPLOY_RC=1 runner_case 1 PASS 0 0 no db-self-check
! grep -qx retry "$RUNNER_TRACE"
MOCK_RETRY_RC=1 runner_case 1 PASS 0 0 no db-self-check
grep -qx retry "$RUNNER_TRACE"
runner_case 1 unavailable 0 0 no db-self-check
! grep -qx deploy "$RUNNER_TRACE"
runner_case 1 HTTP-401 0 0 no db-self-check
! grep -qx deploy "$RUNNER_TRACE"
runner_case 1 plan-mismatch 1 0 yes db-self-check
! grep -qx deploy "$RUNNER_TRACE"
runner_case 1 plan-mismatch 0 1 yes db-self-check
! grep -qx deploy "$RUNNER_TRACE"
runner_case 0 plan-mismatch 0 0 yes db-self-check
[[ "$(cat "$RUNNER_TRACE")" == $'db:auto\ngate\ndb:verify\ndeploy\ngate\nretry' ]]
runner_case 0 HTTP-504 0 0 yes db-self-check
[[ "$(cat "$RUNNER_TRACE")" == $'db:auto\ngate\ndb:verify\ndeploy\ngate\nretry' ]]
runner_case 1 plan-mismatch 0 0 no cloud-check
grep -qx cloud "$RUNNER_TRACE"
runner_case 0 PASS 0 0 no db-check
[[ "$(cat "$RUNNER_TRACE")" == db:check ]]
echo "Server runner syntax, dispatch and guarded recovery tests passed"

python3 "$src/scripts/test-production-schema-retry.py"

# Exercise the public version notes generator through the same reviewed test entry point.
bash "$src/scripts/test-release-notes.sh"

# Test the exact Apple build receipt and beta selector under the reviewed scheduler.
bash "$src/scripts/test-ios-build-receipt.sh"
python3 "$src/scripts/test-mobile-testing.py"

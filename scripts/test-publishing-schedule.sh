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
[[ "$(cat "$MOCK_DISPATCHES")" == deploy-web.yml ]]
echo "Release change gate and watchdog tests passed"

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

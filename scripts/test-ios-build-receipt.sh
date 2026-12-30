#!/usr/bin/env bash
set -euo pipefail
src="$(cd "$(dirname "$0")/.." && pwd)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"
cat > "$tmp/bin/gh" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$2" == --method ]]; then
  ref=
  for arg in "$@"; do
    if [[ "$arg" == ref=* ]]; then ref=${arg#ref=}; fi
  done
  [[ -n "$ref" ]]
  printf 'POST %s\n' "$ref" >> "$TRACE"
  if [[ "${MOCK_FAIL:-none}" == all || ( "${MOCK_FAIL:-none}" == companion && "$ref" == refs/tags/schoolday-ios-build/* ) ]]; then exit 1; fi
else
  printf 'GET %s\n' "$2" >> "$TRACE"
  printf '%s\n' "${MOCK_RECORDED:-$GITHUB_SHA}"
fi
MOCK
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" TRACE="$tmp/trace" GITHUB_REPOSITORY=fixture/schoolday
export GITHUB_SHA="$(printf a%.0s {1..40})" VERSION_NAME=0.0.461 BUILD_NUMBER=1561.1
comp="refs/tags/schoolday-ios-build/v0.0.461/build-1561.1/$GITHUB_SHA"
pub="refs/tags/schoolday-published/ios/v0.0.461/$GITHUB_SHA"
: > "$TRACE"
bash "$src/scripts/record-ios-publication.sh"
[[ "$(cat "$TRACE")" == "POST $comp"$'\n'"POST $pub" ]]
: > "$TRACE"
MOCK_FAIL=all bash "$src/scripts/record-ios-publication.sh"
[[ "$(cat "$TRACE")" == "POST $comp"$'\n'"GET repos/$GITHUB_REPOSITORY/git/ref/${comp#refs/}"$'\n'"POST $pub"$'\n'"GET repos/$GITHUB_REPOSITORY/git/ref/${pub#refs/}" ]]
: > "$TRACE"
if MOCK_FAIL=companion MOCK_RECORDED="$(printf b%.0s {1..40})" bash "$src/scripts/record-ios-publication.sh"; then exit 1; fi
! grep -Fq "POST $pub" "$TRACE"
: > "$TRACE"
if BUILD_NUMBER=461 bash "$src/scripts/record-ios-publication.sh"; then exit 1; fi
[[ ! -s "$TRACE" ]]
: > "$TRACE"
if VERSION_NAME=0.0.0 bash "$src/scripts/record-ios-publication.sh"; then exit 1; fi
[[ ! -s "$TRACE" ]]
if VERSION_NAME=0.0.9999999999 bash "$src/scripts/record-ios-publication.sh"; then exit 1; fi
[[ ! -s "$TRACE" ]]
echo 'Exact Apple build receipt records before the successful marketing marker; fail-closed and idempotent cases passed'

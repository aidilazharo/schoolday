#!/usr/bin/env bash
# Invoked solely after the signed artifact's verified TestFlight upload succeeds.
set -euo pipefail
[[ "${VERSION_NAME:-}" =~ ^0\.0\.[1-9][0-9]{0,9}$ ]]
marketing=${VERSION_NAME##*.}
(( marketing <= 2100000000 ))
[[ "${BUILD_NUMBER:-}" =~ ^[1-9][0-9]{3}\.[1-9][0-9]?$ ]]
major=${BUILD_NUMBER%%.*}
(( major >= 1001 && major <= 9999 ))
[[ "${GITHUB_SHA:-}" =~ ^[a-f0-9]{40}$ ]]
[[ "${GITHUB_REPOSITORY:-}" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]
record(){
  local ref=$1 recorded
  if ! gh api --method POST "repos/$GITHUB_REPOSITORY/git/refs" -f ref="$ref" -f sha="$GITHUB_SHA" --silent; then
    recorded=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/${ref#refs/}" --jq .object.sha)
    [[ "$recorded" == "$GITHUB_SHA" ]]
  fi
}
# Pair exact Apple build identity with the marketing marker. Existing
# publication/ancestry consumers only see their original tag namespace.
record "refs/tags/schoolday-ios-build/v$VERSION_NAME/build-$BUILD_NUMBER/$GITHUB_SHA"
record "refs/tags/schoolday-published/ios/v$VERSION_NAME/$GITHUB_SHA"

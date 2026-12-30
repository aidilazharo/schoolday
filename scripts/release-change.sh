#!/usr/bin/env bash
set -euo pipefail
platform="$1"
case "$platform" in
  web)
    baseline=5196d7f82eb16d9ac8c6fdb22455ca27d701e21e
    inputs=(apps/app apps/web deploy scripts/deploy-domain-web.sh shared database/contracts scripts/generate-database-schema.py scripts/generate-logos.py scripts/generate-app-icon.py scripts/logo-requirements.txt scripts/release-version.sh scripts/release-notes.sh scripts/public-task-release-notes.tsv Dockerfile deploy .github/workflows/deploy-web.yml scripts/release-change.sh)
    ;;
  android)
    baseline=7ae383a969f40e8188354d93934de126807127b4
    inputs=(apps/android shared database/contracts scripts/generate-database-schema.py scripts/generate-logos.py scripts/generate-app-icon.py scripts/logo-requirements.txt scripts/release-version.sh scripts/release-notes.sh scripts/public-task-release-notes.tsv scripts/publish-android-internal.py .github/workflows/publish-android.yml scripts/release-change.sh)
    ;;
  ios)
    baseline=7ae383a969f40e8188354d93934de126807127b4
    inputs=(apps/ios shared database/contracts scripts/generate-database-schema.py scripts/generate-logos.py scripts/generate-app-icon.py scripts/logo-requirements.txt scripts/release-version.sh scripts/release-notes.sh scripts/public-task-release-notes.tsv scripts/build-ios-signed.sh scripts/ios-sdk.py scripts/record-ios-publication.sh .github/workflows/publish-ios.yml scripts/release-change.sh)
    ;;
  *) echo "Invalid release platform" >&2; exit 2 ;;
esac
baseline="${2:-$baseline}"
git cat-file -e "$baseline^{commit}"
last="$baseline"
markers=$(git for-each-ref --format='%(objectname)' "refs/tags/schoolday-published/$platform/")
while IFS= read -r marker; do
  [[ -n "$marker" ]] || continue
  git cat-file -e "$marker^{commit}"
  if git merge-base --is-ancestor "$last" "$marker"; then
    last="$marker"
  elif ! git merge-base --is-ancestor "$marker" "$last"; then
    echo "Divergent publication marker; refusing to publish" >&2
    exit 1
  fi
done <<< "$markers"
head=$(git rev-parse HEAD)
changed=false
if git merge-base --is-ancestor "$head" "$last"; then
  echo "$platform: already covered by a publication"
elif git merge-base --is-ancestor "$last" "$head"; then
  if git diff --quiet "$last" "$head" -- "${inputs[@]}"; then
    echo "$platform: no unpublished source changes"
  else
    status=$?
    [[ "$status" == 1 ]] || exit "$status"
    changed=true
    echo "$platform: unpublished source changes"
  fi
else
  echo "Release source is not descended from the last published revision" >&2
  exit 1
fi
printf 'changed=%s\n' "$changed" >> "${GITHUB_OUTPUT:-/dev/stdout}"

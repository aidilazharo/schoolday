#!/usr/bin/env bash
# Install only a verified, successfully published domain bundle. No local web build.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
dest=/srv/schoolday
repo=aidilazharo/schoolday
[[ -f "$dest/.deploy-enabled" ]] || { echo 'Schoolday domain deployment not enabled'; exit 0; }
[[ -d "$dest/releases" && ! -L "$dest" && ! -L "$dest/releases" ]] || { echo 'Unsafe domain deployment directory' >&2; exit 1; }
exec 7>"$dest/.deploy.lock"
flock -n 7 || exit 0
markers=$(git ls-remote --tags origin 'refs/tags/schoolday-published/web/*')
[[ -n "$markers" ]] || { echo 'No confirmed web publication yet'; exit 0; }
sha=$(python3 -c '
import sys,subprocess
marks={line.split()[0] for line in sys.stdin if line.strip()}
history=subprocess.check_output(["git","rev-list","--first-parent","HEAD"],text=True).splitlines()
print(next((v for v in history if v in marks),""))
' <<< "$markers")
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo 'No published revision in synchronized main'; exit 0; }
if [[ -f "$dest/current/release-sha" && "$(cat "$dest/current/release-sha")" == "$sha" ]]; then
    echo "Schoolday domains already serving $sha"; exit 0
fi
python3 "$root/scripts/check-main-ci.py" --source "$sha"
runs=$(gh run list --repo "$repo" --workflow deploy-web.yml --branch main --commit "$sha" --status success --limit 50 --json databaseId --jq '.[].databaseId')
[[ -n "$runs" ]] || { echo 'No successful web workflow for publication marker yet'; exit 0; }
temp=$(mktemp -d "$dest/releases/.incoming.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
found=false
for run in $runs; do
    [[ "$run" =~ ^[0-9]+$ ]] || exit 1
    if gh run download "$run" --repo "$repo" --name schoolday-domain-web --dir "$temp"; then
        if [[ -f "$temp/release-sha" && "$(cat "$temp/release-sha")" == "$sha" && -s "$temp/site/index.html" && -s "$temp/app/index.html" ]]; then found=true; break; fi
    fi
    rm -rf -- "$temp"; mkdir -m 700 -- "$temp"
done
[[ "$found" == true ]] || { echo 'Verified domain artifact unavailable or expired' >&2; exit 1; }
# Do not publish symlinks or nonregular files from the archive.
[[ -z "$(find "$temp" ! -type f ! -type d -print -quit)" ]] || exit 1
chmod -R a+rX "$temp"
if [[ ! -e "$dest/releases/$sha" ]]; then mv -T "$temp" "$dest/releases/$sha"; fi
[[ -f "$dest/releases/$sha/release-sha" && "$(cat "$dest/releases/$sha/release-sha")" == "$sha" ]] || exit 1
link="$dest/.current-$$"
ln -s "releases/$sha" "$link"
mv -Tf "$link" "$dest/current"
echo "Schoolday domains deployed $sha"

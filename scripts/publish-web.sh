#!/usr/bin/env bash
set -euo pipefail
umask 022

if [[ "${PINGPONG_WEBHOOK_EVENT:-push}" != push ]]; then
  exit 0
fi

if [[ $# != 1 ]]; then
  printf 'Usage: %s <site-directory>\n' "$0" >&2
  exit 2
fi

site=$1
releases="$site/releases"
mkdir -p -- "$releases"

exec 9>"$site/deploy.lock"
flock 9
curl_options=(--fail --silent --show-error --connect-timeout 5 --max-time 30 --retry 2)
revision=$(curl "${curl_options[@]}" https://api.github.com/repos/tans/pingpong/git/ref/heads/main \
  | python3 -c 'import json, sys; print(json.load(sys.stdin)["object"]["sha"])')
if [[ ! $revision =~ ^[0-9a-f]{40}$ ]]; then
  printf 'Invalid main revision: %s\n' "$revision" >&2
  exit 1
fi
release="$releases/$revision"

if [[ $(readlink "$site/current" || true) == "releases/$revision" && -s "$release/index.html" ]]; then
  printf 'Already published %s\n' "$revision"
  exit 0
fi

staging=$(mktemp -d "$site/.publish.XXXXXX")
trap 'rm -r -- "$staging"' EXIT

if [[ ! -d "$release" ]]; then
  mkdir -- "$staging/site"
  archive="$staging/pingpong.tar.gz"
  curl "${curl_options[@]}" --output "$archive" "https://codeload.github.com/tans/pingpong/tar.gz/$revision"
  tar --extract --gzip --file="$archive" --directory="$staging/site" \
    --strip-components=1 --no-same-owner --no-same-permissions --wildcards --no-wildcards-match-slash \
    "pingpong-$revision/*.html" "pingpong-$revision/src"
  if [[ ! -s "$staging/site/index.html" || -n $(find "$staging/site" -type l -print -quit) ]]; then
    printf 'Invalid web release %s\n' "$revision" >&2
    exit 1
  fi
  printf '%s\n' "$revision" >"$staging/site/version.txt"
  mv -T -- "$staging/site" "$release"
fi

ln -s "releases/$revision" "$staging/current"
mv -Tf -- "$staging/current" "$site/current"
printf 'Published %s\n' "$revision"

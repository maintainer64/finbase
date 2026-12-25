#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 3 || ! ${1:-} =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage: $0 <vVERSION> <extension-build-directory> <output-directory>" >&2
  exit 1
fi

tag=$1
script_dir=$(cd "$(dirname "$0")" && pwd)
build_dir=$(cd "$2" && pwd)
test -f "$build_dir/index.html"
test -f "$build_dir/service-worker.js"
if ! jq -e --arg version "${tag#v}" '.manifest_version == 3 and .version == $version' \
  "$build_dir/manifest.json" >/dev/null; then
  echo "The Manifest V3 version must match the release tag $tag" >&2
  exit 1
fi

mkdir -p "$3"
output_dir=$(cd "$3" && pwd)
tmp_dir=$(mktemp -d "$output_dir/.chrome-web-store.XXXXXX")
trap 'rm -f "$tmp_dir/package.zip"; rmdir "$tmp_dir"' EXIT

cd "$build_dir"
zip -qyX "$tmp_dir/package.zip" manifest.json index.html service-worker.js \
  assets/*.js assets/*.css icons/icon-{16,32,48,128}.png
python3 "$script_dir/check-chrome-web-store.py" "$tmp_dir/package.zip" "${tag#v}"
mv "$tmp_dir/package.zip" "$output_dir/finbase-chrome-web-store-$tag.zip"

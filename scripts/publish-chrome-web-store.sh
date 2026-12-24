#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || ! -f ${1:-} ]]; then
  echo "Usage: $0 <chrome-web-store.zip>" >&2
  exit 1
fi

: "${CWS_ACCESS_TOKEN:?Missing Chrome Web Store access token}"
: "${CWS_PUBLISHER_ID:?Missing Chrome Web Store publisher ID}"
: "${CWS_EXTENSION_ID:?Missing Chrome Web Store extension ID}"

file=$1
version=$(unzip -p "$file" manifest.json | jq -er '.version')
api=https://chromewebstore.googleapis.com
item="publishers/$CWS_PUBLISHER_ID/items/$CWS_EXTENSION_ID"
request() {
  local response
  if ! response=$(curl --fail-with-body --silent --show-error --max-time 120 \
    --header "Authorization: Bearer $CWS_ACCESS_TOKEN" "$@"); then
    printf '%s\n' "$response" >&2
    return 1
  fi
  printf '%s\n' "$response"
}

status=$(request "$api/v2/$item:fetchStatus")
if jq -e --arg version "$version" '
  any(.publishedItemRevisionStatus.distributionChannels[]?; .crxVersion == $version)
  or (.submittedItemRevisionStatus.state == "PENDING_REVIEW"
      and any(.submittedItemRevisionStatus.distributionChannels[]?; .crxVersion == $version))
' <<<"$status" >/dev/null; then
  echo "Chrome Web Store version $version is already published or in review."
  exit 0
fi

if jq -e '.submittedItemRevisionStatus.state == "PENDING_REVIEW"
          or .submittedItemRevisionStatus.state == "STAGED"
          or .lastAsyncUploadState == "IN_PROGRESS"' <<<"$status" >/dev/null; then
  echo "Chrome Web Store has an active submission or upload. Retry after it clears." >&2
  exit 1
fi

upload=$(request --request POST --upload-file "$file" "$api/upload/v2/$item:upload")
state=$(jq -er '.uploadState' <<<"$upload")
for ((attempt = 0; attempt < 24; attempt++)); do
  [[ $state == IN_PROGRESS ]] || break
  sleep 5
  upload=$(request "$api/v2/$item:fetchStatus")
  state=$(jq -er '.lastAsyncUploadState' <<<"$upload")
done

if [[ $state != SUCCEEDED ]]; then
  echo "Chrome Web Store upload ended with state $state" >&2
  jq . <<<"$upload" >&2
  exit 1
fi

submission=$(request --request POST --header 'Content-Type: application/json' \
  --data '{"publishType":"DEFAULT_PUBLISH"}' "$api/v2/$item:publish")
jq . <<<"$submission"
jq -e '.state == "PENDING_REVIEW" or .state == "PUBLISHED"' <<<"$submission" >/dev/null

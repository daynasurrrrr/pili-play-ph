#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# React storefront is the root page; the unchanged secure owner UI lives alongside it.
cp index.html storefront/dist/admin.html
cp -R src storefront/dist/src
find storefront/dist/src -name '*.test.js' -delete
mkdir -p storefront/dist/assets
cp -R assets/. storefront/dist/assets/

# Version the entire module graph, including the API imported by main.js.
version=$(find src -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-12)
target="storefront/dist/owner-$version"
mkdir -p "$target"
cp -R storefront/dist/src/. "$target/"
grep -q 'Move to Trash' "$target/main.js"
grep -q 'manage_order_cleanup' "$target/api.js"
sed -i "s|\./src/|./owner-$version/|g; s|<title>.*</title>|<title>Pili Play PH — Owner Dashboard · $version</title>|" storefront/dist/admin.html
printf '\n/admin\n  Cache-Control: no-cache, must-revalidate\n/admin.html\n  Cache-Control: no-cache, must-revalidate\n' >> storefront/dist/_headers

# Stamp both live pages so the production check can distinguish stale builds.
if [[ -n "${CF_PAGES_COMMIT_SHA:-}" ]]; then
  [[ "$CF_PAGES_COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]
  for page in storefront/dist/{index,admin}.html; do
    sed -i "s|</head>|<meta name=\"release\" content=\"$CF_PAGES_COMMIT_SHA\"></head>|" "$page"
  done
fi

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# React storefront is the root page; the unchanged secure owner UI lives alongside it.
cp index.html storefront/dist/admin.html
cp -R src storefront/dist/src
find storefront/dist/src -name '*.test.js' -delete
mkdir -p storefront/dist/assets
cp -R assets/. storefront/dist/assets/

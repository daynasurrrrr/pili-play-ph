#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p storefront/public storefront/backend
for archive in storefront/artwork/*.zip; do unzip -oq "$archive" -d storefront/public; done
cp src/api.js src/config.js storefront/backend/

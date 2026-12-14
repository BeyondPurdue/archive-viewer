#!/bin/bash
# macOS: double-click to start the viewer. First start installs the libraries and, without data, a synthetic demo.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  osascript -e 'display dialog "Archive Viewer needs Node.js 20 or newer. Install the macOS package from nodejs.org, then open this file again." buttons {"OK"} default button 1'
  open "https://nodejs.org/en/download"; exit 1
fi
[ -d node_modules/@duckdb ] || npm ci --omit=dev || exit 1
if [ -z "$(find data -name '*.parquet' ! -name '_*' 2>/dev/null | head -1)" ]; then
  # First start: decode the archive samples shipped in samples/<plant>/disk (+ samples/<plant>/bdm for names).
  for S in samples/*/; do
    P=$(basename "$S")
    [ -d "$S/disk" ] || continue
    echo "First start: decoding sample archive '$P' ..."
    node bin/decode.mjs "$S/disk" --out data --plant "$P" || exit 1
    [ -d "$S/bdm" ] && node bin/bdm.mjs "$S/bdm" --out "data/$P/_tags.parquet"
  done
fi
if [ -z "$(find data -name '*.parquet' ! -name '_*' 2>/dev/null | head -1)" ]; then
  echo "No archive data and no samples: creating the synthetic demo. Import real archive disks in the browser, tab Plants and import."
  npm run demo || exit 1
fi
OPEN_BROWSER=1 node server/server.mjs

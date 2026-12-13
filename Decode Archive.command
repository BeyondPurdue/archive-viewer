#!/bin/bash
# macOS: double-click, choose an archive disk folder (copy of a MOD disk), give the plant a short name.
# The source folder is only read. Output goes to ./data/<plant>/<disk>/<TAV>.parquet
cd "$(dirname "$0")" || exit 1
[ -d node_modules/@duckdb ] || npm ci --omit=dev || exit 1
SRC=$(osascript -e 'POSIX path of (choose folder with prompt "Choose an archive disk folder (a copy of one archive disk)")') || exit 0
PLANT=$(osascript -e 'text returned of (display dialog "Short plant name (letters and digits):" default answer "plant")') || exit 0
PLANT=$(echo "$PLANT" | tr -cd 'A-Za-z0-9_-')
node bin/decode.mjs "$SRC" --out data --plant "${PLANT:-plant}" || exit 1
if osascript -e 'button returned of (display dialog "Import tag names from a signal database extract folder (bpr_signal.dat, bpr_kennz.dat)?" buttons {"Skip", "Choose folder"} default button 2)' | grep -q Choose; then
  BDM=$(osascript -e 'POSIX path of (choose folder with prompt "Choose the signal database extract folder")') && node bin/bdm.mjs "$BDM" --out "data/${PLANT:-plant}/_tags.parquet"
fi
echo "Done. Start 'Archive Viewer.command' (restart it if it is already running)."

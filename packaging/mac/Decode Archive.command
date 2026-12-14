#!/bin/bash
# Decode Archive for macOS: choose a copy of an archive disk folder, then the viewer opens. Sources are only read.
cd "$(dirname "$0")" || exit 1
xattr -dr com.apple.quarantine . 2>/dev/null
OPEN_BROWSER=1 exec ./runtime/node app/bin/launch.mjs decode

#!/bin/bash
# Archive Viewer for macOS: double-click (if blocked: System Settings, Privacy & Security, Open Anyway). Close this window to stop.
cd "$(dirname "$0")" || exit 1
xattr -dr com.apple.quarantine . 2>/dev/null   # the bundled runtime came in a download; allow it to run
OPEN_BROWSER=1 exec ./runtime/node app/bin/launch.mjs

Free reader for the long-term process archive of legacy DCS installations. Ready-to-run packages: Node.js and DuckDB are included, nothing else to install. Each package was started and checked end to end on its own system before publishing.

**Downloads**
- Windows 10/11 (x64): `Archive-Viewer-…-Windows-x64-Setup.exe`. Per-user install, no administrator rights. Start menu: "Archive Viewer" and "Decode Archive".
- macOS (Apple Silicon): `Archive-Viewer-…-macOS-AppleSilicon.zip`. Unzip, double-click `Archive Viewer.command`. If macOS blocks it: System Settings, Privacy & Security, "Open Anyway", or in Terminal inside the folder: `xattr -dr com.apple.quarantine .`
- Linux (x64): `Archive-Viewer-…-Linux-x64.tar.xz`. Unpack, run `./archive-viewer`.
- `SHA256SUMS.txt`: checksums of the three files.

**What is new in 0.3.0**
- One-click packages for Windows, macOS and Linux.
- The first start opens a synthetic demo plant; no plant data is included.
- "Decode Archive" asks for a copy of an archive disk folder, a plant name and optionally the signal database extract, then opens the viewer.
- The viewer only answers to 127.0.0.1 and localhost; it picks the next free port if 8080 is busy.

Source files are only read. Nothing is sent anywhere. Please never attach real plant data to issues or discussions. Licence: Apache 2.0.

Free reader for the long-term process archive of legacy DCS installations. Ready-to-run packages: Node.js and DuckDB are included, nothing else to install. Each package was started and checked end to end on its own system before publishing.

**Downloads**
- Windows 10/11 (x64): `Archive-Viewer-…-Windows-x64-Setup.exe`. Per-user install, no administrator rights. Start menu: "Archive Viewer".
- macOS (Apple Silicon): `Archive-Viewer-…-macOS-AppleSilicon.zip`. Unzip, double-click `Archive Viewer.command`. If macOS blocks it: System Settings, Privacy & Security, "Open Anyway", or in Terminal inside the folder: `xattr -dr com.apple.quarantine .`
- Linux (x64): `Archive-Viewer-…-Linux-x64.tar.xz`. Unpack, run `./archive-viewer`.
- `SHA256SUMS.txt`: checksums of the three files.

**What is new in 0.4.2**
- One program: archives are imported in the browser, tab "Plants and import", with progress on the page. The same tab switches between plants. The separate "Decode Archive" launcher is gone.
- Times no longer move with the computer's time zone (on computers not set to UTC the timeline drew bars over the names).
- Signals that the signal database extract does not list by name are named from their block instance: plant designation, instance text, block type, cabinet and slot.
- Event class, cause and quality code are decoded from every record; the Events tab filters by class and by quality.
- SOE Explorer: home with events at a glance coloured by class, saved studies, trip candidates, a timeline grouped by class and a signal card.

**What is new in 0.4.0**
- Binary signals decode correctly: the state comes from the flag byte, not from the unused value field. Binary charts show 0/1 steps with the signal's text.
- New Events (SOE) tab: all binary state changes in time order to the millisecond, with filter, density strip, busiest minutes, most active signals, a per-signal timeline in order of first change, per-signal history and CSV export.
- The demo plant now has 12 binary signals and an invented trip sequence.
- Archives decoded with 0.3.0 still open; decoding again with 0.4.0 is recommended.

Source files are only read. Nothing is sent anywhere. Please never attach real plant data to issues or discussions. Licence: Apache 2.0.

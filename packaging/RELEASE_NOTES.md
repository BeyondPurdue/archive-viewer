Free reader for the long-term process archive of legacy DCS installations. Ready-to-run packages: Node.js and DuckDB are included, nothing else to install. Each package was started and checked end to end on its own system before publishing.

**Downloads**
- Windows 10/11 (x64): `Archive-Viewer-…-Windows-x64-Setup.exe`. Per-user install, no administrator rights. Start menu: "Archive Viewer".
- macOS (Apple Silicon): `Archive-Viewer-…-macOS-AppleSilicon.zip`. Unzip, double-click `Archive Viewer.command`. If macOS blocks it: System Settings, Privacy & Security, "Open Anyway", or in Terminal inside the folder: `xattr -dr com.apple.quarantine .`
- Linux (x64): `Archive-Viewer-…-Linux-x64.tar.xz`. Unpack, run `./archive-viewer`.
- `SHA256SUMS.txt`: checksums of the three files.

**What is new in 0.6.2**
- SOE Explorer no longer runs the browser out of memory on archives with chattering signals. A signal with more than 400 changes in the timeline window is drawn as a shaded band of changes per time slot; zoom in to see each change.
- The Mac and Linux packages unpack into "Archive Viewer for Mac" and "Archive Viewer for Linux", so the two cannot be mixed up.

**What is new in 0.6.1**
- Disks can be added to a plant at any time under the same plant name. Every archive file is checked by its content (SHA-256) before decoding; a file already in the plant is skipped, also when it comes from a copy under another folder name. The import shows how many files were already imported.
- Files decoded by an older decoder version are decoded again in place. The command line option `--force` decodes everything again.
- Data range marks periods that appear on two different disks.

**What is new in 0.6.0**
- Signal list loads 400 signals at a time with "Show the next 400"; no more cap at 300.
- Navigator: every signal as a tree, by plant designation (unit, system, equipment) or by location (functional area, AP, cabinet, equipment), with counts, search, "Chart these" and "Save as group".
- Your own signal groups: save the selection or a navigator branch as a group, rename, delete, remove members, copy a group of the extract to your groups. They work on the Signals, Events and Reports tabs. Charts of a group use its colours and scales from the extract.
- New Reports tab: up to 40 signals per report, average, minimum, maximum, first or last value for analog signals, state changes, time in state 1 or end state for binary signals, steps from 1 minute to 1 day including 8-hour shifts, a total row, print or PDF, CSV, saved layouts.
- New Data range tab: archive files on the time axis with gaps, values per day, how the signals got their names per functional area, a summary of the signal database extract and the list of archive files.
- New Manual tab: the user manual inside the program.
- Statistics: Pareto labels show the full designation.
- Import the signal database extract again (step 3 only) for group colours, scales and the extract summary.

**What is new in 0.5.0**
- Signals tab: up to 12 signals; "One chart" shows analog signals (own scales, upper band) and binary signals (step lanes, lower band) together. Mouse wheel zooms around the pointer, drag zooms or pans, arrow keys move, + and - zoom. Each chart can be moved up, down or removed.
- Signal list sorts by values, designation, description, address (with headings per functional area and AP), AP or cabinet. Search also finds cabinet, block type and signal group names.
- Signal groups of the signal database extract (trend and log groups): search them, list their members, chart the members. Existing plants need the extract imported again to read the groups.
- Events list: click a column header to sort.
- SOE Explorer timeline: sort by designation, changes, first change or address, group by class, functional area, AP or cabinet, drag rows into your own order (kept in saved studies), mouse-wheel zoom, drag to pan, smooth moves.
- New Statistics tab: Pareto chart and sortable table of state changes per signal, functional area, AP, cabinet, block type, signal group or class, with cumulative share and the 80 % line, CSV export; click a row to look closer.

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

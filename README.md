# Archive Viewer — Beyond Purdue

A free reader for the long-term process archive of legacy DCS installations. It reads copies of archive disks (`L_PROZ` files, header `PDA_003`), turns them into Parquet files, adds tag names from the plant's signal database extract, and shows the tags in a small web viewer on your own computer. No original vendor software is needed.

- **Read-only.** Source files are only read, never changed. Nothing is sent anywhere; the viewer listens on 127.0.0.1 only.
- **Open formats.** Output is plain Parquet, one file per archive file, readable by DuckDB, Python, R or Excel add-ins.
- **Community:** [r/BeyondPurdue](https://www.reddit.com/r/BeyondPurdue/) and [beyondpurdue.com](https://www.beyondpurdue.com)
- **License:** Apache 2.0 — © 2026 Beyond Purdue contributors

Status: early release. Analog values decode correctly where checked; see "Known limits".

## Please never share plant data

Do not attach real archive files, plant names, signal lists or screenshots of real plant data to issues or discussions. Describe the error and use the synthetic demo (`npm run demo`) to reproduce it.

## Download (nothing else to install)

Ready-to-run packages are on the [Releases page](https://github.com/BeyondPurdue/archive-viewer/releases/latest). Node.js and DuckDB are included.

- **Windows 10/11 (x64):** `Archive-Viewer-<version>-Windows-x64-Setup.exe`. Installs for your user only, no administrator rights. Start menu: "Archive Viewer".
- **macOS (Apple Silicon):** `Archive-Viewer-<version>-macOS-AppleSilicon.zip`. Unzip, then double-click `Archive Viewer.command`. If macOS blocks it: System Settings, Privacy & Security, "Open Anyway". Or in Terminal, inside the unzipped folder: `xattr -dr com.apple.quarantine .`
- **Linux (x64):** `Archive-Viewer-<version>-Linux-x64.tar.xz`. Unpack, then `./archive-viewer`.

The first start opens a synthetic demo plant in your browser. To read your own disk, open the tab "Plants and import": choose a copy of an archive disk folder, give a short plant name and, optionally, choose the signal database extract folder. The import runs on your computer with progress on the page; then the viewer opens with your data. The same tab switches between plants. Data is kept in `Documents/Archive Viewer`.

## From source (macOS, Linux, Windows)

Needs Node.js 20 or newer from [nodejs.org](https://nodejs.org).

    git clone https://github.com/BeyondPurdue/archive-viewer.git
    cd archive-viewer
    npm ci
    npm run demo        # synthetic demo disk with names
    npm start           # opens http://127.0.0.1:8080

On macOS you can also double-click `Archive Viewer.command` (first time: right-click, Open).

## Your own archive

    node bin/decode.mjs <disk folder | TAV folder | L_PROZ file> --out data --plant <name> [--jobs N]
    node bin/bdm.mjs <folder with bpr_signal.dat and bpr_kennz.dat> --out data/<name>/_tags.parquet
    npm start           # DATA_DIR=... PORT=... optional

In the packages, the same import runs from the tab "Plants and import" in the browser.

Output: `data/<plant>/<disk>/<TAV>.parquet`. Every file carries the decoder version, the source name and the SHA-256 of its source file. Names are never mixed between plants.

## What it decodes

- Header, catalogue count and all value records: function block, processor, instance, channel, block type, signal type, cause, quality, flags, 8-byte value and time (seconds plus nanoseconds).
- Tag names (plant designation, signal, description, unit, range) joined on the archive address from the signal database extract.
- Binary signals: the state is bit 0 of flag byte 30 (the 8-byte value field of a binary record is not used). Binary charts are drawn as 0/1 steps with the signal's text for state 1.
- Viewer, Signals tab: search by plant designation or description, up to 4 trends on one zoomable time axis (min/max per pixel), raw records.
- Viewer, Events (SOE) tab: every binary state change in time order to the millisecond, duplicates between archive files removed; filter by words, state, event class (alarm, warning, tolerance, faults, operator actions) and quality; event density strip with drag-to-zoom; busiest minutes (often trips or upsets); signals with the most changes; a timeline with one row per signal in the order of its first change; per-signal history of changes; CSV export with class, cause and quality.
- Viewer, SOE Explorer tab: events at a glance over the whole archive, coloured by class; click or drag to zoom; trip candidates (minutes with the most alarm signals changing); saved studies with a note, kept in your browser; a timeline grouped by class (warnings, alarms, faults, tolerance, operator actions, signal changes) with a time cursor to the millisecond and a minimap; a signal card with its whole history coloured by class and its place in the system (functional area, automation processor, cabinet and slot, block instance) from the signal database extract.

## Known limits

- Some signal types (-5 to -12) are not decoded yet. Event class, cause and quality codes are decoded; the address is functional area, automation processor, instance and I/O number.
- The Events and SOE Explorer tabs show binary state changes from the process archive. Each record carries the signal's event class, the cause and a quality code, and the viewer decodes all three. Analog limit messages and operator commands are in the archive too, but these tabs do not list them yet.
- Only archive files with header `PDA_003` have been tested.
- Signals the signal database extract does not list by name (block outputs) are named from the block instance (`bpr_instanz` or `bpr_om_instanz`) and the connector names of the block type (`bpr_typea`). Where the extract has no connector name, the output shows as `#<I/O number>`; the card marks these names as derived.

## Measured

On one real archive disk of 100 archive files (4.2 GB, 100.0 million values), on a 4-core Linux machine: decoded in 58 s with 4 workers to 734 MB of Parquet. Viewer start over the 100 files: 2.3 s, with the 11.4 million binary events ready after 5.9 s (about 1.8 GB of memory in total); one tag across all files: 50 to 250 ms; one page of events: 0.2 to 1.7 s. The Node decoder output matched the Python reference decoder in `tools/` row by row on one real archive file.

## Tests

    npm test            # end-to-end test on synthetic data

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
